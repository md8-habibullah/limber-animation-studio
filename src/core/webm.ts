import type { SoundTrack } from "./track";

export interface VideoFrameData {
  readonly data: Uint8Array;
  readonly key: boolean;
  /** Milliseconds from the start. */
  readonly at: number;
}

const bytesOf = (value: number, length: number) => Array.from({ length }, (_, i) => Math.floor(value / 256 ** (length - 1 - i)) % 256);
/** A length as WebM writes it, always in 8 bytes. */
const size = (n: number) => [0x01, ...bytesOf(n, 7)];
type Part = Uint8Array | number[];
const lengthOf = (parts: readonly Part[]) => parts.reduce((n, p) => n + p.length, 0);
function box(id: number[], ...parts: Part[]): Uint8Array {
  const head = [...id, ...size(lengthOf(parts))];
  const out = new Uint8Array(head.length + lengthOf(parts));
  out.set(head);
  let at = head.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const whole = (id: number[], v: number) => box(id, bytesOf(v, v < 256 ? 1 : v < 65536 ? 2 : 4));
const words = (id: number[], v: string) => box(id, new TextEncoder().encode(v));
const real = (id: number[], v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return box(id, b); };

/** Puts encoded pictures into a WebM video file. */
export function webmOf(frames: readonly VideoFrameData[], video: { width: number; height: number; codec: "V_VP8" | "V_VP9"; milliseconds: number }, sound: SoundTrack | null = null): Uint8Array {
  const clusters: Uint8Array[] = [];
  let blocks: Uint8Array[] = [];
  let start = 0;
  const close = () => { if (blocks.length) clusters.push(box([0x1f, 0x43, 0xb6, 0x75], whole([0xe7], start), ...blocks)); blocks = []; };
  // Pictures and sound in the order they are needed. A picture comes before the sound of the same moment.
  const all = [...frames.map((f) => ({ ...f, track: 0x81 })), ...(sound?.packets.map((p) => ({ ...p, key: true, track: 0x82 })) ?? [])].sort((a, b) => a.at - b.at || a.track - b.track);
  for (const f of all) {
    const at = Math.round(f.at);
    // A block's time is counted from its cluster in 16 bits, so a new cluster starts at each key picture.
    if (!blocks.length || (f.key && f.track === 0x81) || at - start > 30_000) { close(); start = at; }
    blocks.push(box([0xa3], [f.track, ...bytesOf(at - start, 2), f.key ? 0x80 : 0], f.data));
  }
  close();
  return new Uint8Array([
    ...box([0x1a, 0x45, 0xdf, 0xa3], whole([0x42, 0x86], 1), whole([0x42, 0xf7], 1), whole([0x42, 0xf2], 4), whole([0x42, 0xf3], 8), words([0x42, 0x82], "webm"), whole([0x42, 0x87], 4), whole([0x42, 0x85], 2)),
    ...segment(clusters, video, sound),
  ]);
}
function segment(clusters: Uint8Array[], v: { width: number; height: number; codec: string; milliseconds: number }, sound: SoundTrack | null): Uint8Array {
  const info = box([0x15, 0x49, 0xa9, 0x66], whole([0x2a, 0xd7, 0xb1], 1_000_000), real([0x44, 0x89], v.milliseconds), words([0x4d, 0x80], "Limber"), words([0x57, 0x41], "Limber"));
  const track = box([0xae], whole([0xd7], 1), whole([0x73, 0xc5], 1), whole([0x83], 1), words([0x86], v.codec), box([0xe0], whole([0xb0], v.width), whole([0xba], v.height)));
  const heard = sound ? [box([0xae], whole([0xd7], 2), whole([0x73, 0xc5], 2), whole([0x83], 2), words([0x86], "A_OPUS"), box([0x63, 0xa2], sound.setup), whole([0x56, 0xaa], Math.round((new DataView(sound.setup.buffer, sound.setup.byteOffset).getUint16(10, true) / 48_000) * 1e9)), whole([0x56, 0xbb], 80_000_000), box([0xe1], real([0xb5], sound.rate), whole([0x9f], sound.channels)))] : [];
  return box([0x18, 0x53, 0x80, 0x67], info, box([0x16, 0x54, 0xae, 0x6b], track, ...heard), ...clusters);
}
