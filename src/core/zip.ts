/** One file inside a ZIP. It is unpacked only when asked for. */
export interface Packed {
  readonly path: string;
  readonly size: number;
  open(): Promise<Blob>;
}

const MB = 1024 * 1024;
/** Far above any real character pack, and low enough that a hostile file cannot fill the computer. */
const LIMITS = { files: 20_000, one: 1024 * MB, all: 4096 * MB };

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

const viewOf = async (file: Blob, from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
const big = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

function nameOf(bytes: Uint8Array, unicode: boolean): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    if (unicode) return new TextDecoder().decode(bytes);
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** A path that stays inside its own folder, whatever the file asks for. */
export const safePath = (path: string): string =>
  path.normalize("NFC").replaceAll("\\", "/").split("/").filter((p) => p && p !== "." && p !== ".." && !/^[a-z]:$/i.test(p)).join("/");

export async function isZip(file: Blob): Promise<boolean> {
  if (file.size < 22) return false;
  const start = (await viewOf(file, 0, 4)).getUint32(0, true);
  return start === 0x04034b50 || start === 0x06054b50;
}

/** Lists what a ZIP holds from the table at its end, without unpacking anything. */
export async function readZip(file: Blob): Promise<Packed[]> {
  const broken = (why: string) => new Error(`This ZIP file could not be opened. ${why}`);
  const from = Math.max(0, file.size - 65_557);
  const tail = await viewOf(file, from, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw broken("It is damaged, or its download was not finished.");
  let count = tail.getUint16(end + 10, true);
  let size = tail.getUint32(end + 12, true);
  let at = tail.getUint32(end + 16, true);
  if (end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const place = big(tail, end - 12);
    const more = await viewOf(file, place, place + 56);
    if (more.byteLength < 56 || more.getUint32(0, true) !== 0x06064b50) throw broken("It is damaged.");
    [count, size, at] = [big(more, 32), big(more, 40), big(more, 48)];
  }
  if (count > LIMITS.files) throw broken(`It holds more than ${LIMITS.files.toLocaleString("en")} files.`);
  if (at + size > file.size) throw broken("It is damaged, or it is one part of several.");

  const table = await viewOf(file, at, at + size);
  const bytes = new Uint8Array(table.buffer);
  const out: Packed[] = [];
  let total = 0;
  for (let p = 0, n = 0; n < count; n++) {
    if (p + 46 > table.byteLength || table.getUint32(p, true) !== 0x02014b50) throw broken("It is damaged.");
    const flags = table.getUint16(p + 8, true);
    const method = table.getUint16(p + 10, true);
    const crc = table.getUint32(p + 16, true);
    let packed = table.getUint32(p + 20, true);
    let whole = table.getUint32(p + 24, true);
    const [long, extra, note] = [28, 30, 32].map((k) => table.getUint16(p + k, true)) as [number, number, number];
    let head = table.getUint32(p + 42, true);
    const raw = nameOf(bytes.subarray(p + 46, p + 46 + long), Boolean(flags & 0x800));
    // Files over 4 GB keep their real numbers in an extra field.
    for (let e = p + 46 + long; e + 4 <= p + 46 + long + extra;) {
      const [id, len] = [table.getUint16(e, true), table.getUint16(e + 2, true)];
      if (id === 1) {
        let v = e + 4;
        const next = (now: number) => { if (now !== 0xffffffff || v + 8 > table.byteLength) return now; v += 8; return big(table, v - 8); };
        whole = next(whole);
        packed = next(packed);
        head = next(head);
      }
      e += 4 + len;
    }
    p += 46 + long + extra + note;
    const path = safePath(raw);
    if (!path || /[\\/]$/.test(raw)) continue;
    if (whole > LIMITS.one) throw broken(`"${path}" in it is larger than 1 GB.`);
    total += whole;
    if (total > LIMITS.all) throw broken("What is in it is larger than 4 GB.");
    let opened: Promise<Blob> | null = null;
    out.push({ path, size: whole, open: () => (opened ??= unpack(file, { path, head, packed, whole, method, crc, locked: Boolean(flags & 1) })) });
  }
  return out;
}

async function unpack(file: Blob, item: { path: string; head: number; packed: number; whole: number; method: number; crc: number; locked: boolean }): Promise<Blob> {
  const { path } = item;
  if (item.locked) throw new Error(`"${path}" is locked with a password. Unpack the ZIP yourself, then bring in the files.`);
  if (item.method !== 0 && item.method !== 8) throw new Error(`"${path}" is packed in a way that is not supported. Unpack the ZIP yourself, then bring in the files.`);
  const damaged = () => new Error(`"${path}" is damaged inside the ZIP file.`);
  const head = await viewOf(file, item.head, item.head + 30);
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw damaged();
  const start = item.head + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const inside = file.slice(start, start + item.packed);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  let sum = -1;
  try {
    const stream = item.method ? inside.stream().pipeThrough(new DecompressionStream("deflate-raw")) : inside.stream();
    for (const reader = stream.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      // The table at the end can lie about sizes, so what comes out is counted.
      if (size > item.whole) { void reader.cancel().catch(() => {}); throw damaged(); }
      for (const b of value) sum = CRC[(sum ^ b) & 255]! ^ (sum >>> 8);
      parts.push(value as Uint8Array<ArrayBuffer>);
    }
  } catch {
    throw damaged();
  }
  if (size !== item.whole || (~sum >>> 0) !== item.crc) throw damaged();
  return new Blob(parts);
}
