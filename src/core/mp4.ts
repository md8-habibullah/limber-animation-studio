import type { SoundTrack } from "./track";
import type { VideoFrameData } from "./webm";

type Part = Uint8Array | readonly number[];
const u8 = (v: number) => [v & 255];
const u16 = (v: number) => [(v >> 8) & 255, v & 255];
const u32 = (v: number) => [Math.floor(v / 2 ** 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];
const word = (text: string) => [...new TextEncoder().encode(text)];
const zeros = (n: number) => new Array<number>(n).fill(0);

function join(parts: readonly Part[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const box = (kind: string, ...parts: Part[]): Uint8Array => { const inside = join(parts); return join([u32(inside.length + 8), word(kind), inside]); };
/** A box that starts with its version and flags. */
const full = (kind: string, flags: number, ...parts: Part[]) => box(kind, u32(flags), ...parts);
const table = (rows: readonly (readonly number[])[]) => [...u32(rows.length), ...rows.flat()];
/** Turns nothing and moves nothing. */
const STRAIGHT = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);

export interface Film { readonly width: number; readonly height: number; readonly fps: number; /** What the encoder says about its pictures, as `avcC` holds it. */ readonly setup: Uint8Array; /** Numbers for the primaries, the curve and the matrix of its colors, and whether they use the full range. */ readonly color?: readonly [number, number, number, boolean] | undefined }

/** What tells a player how its sound is made. */
function soundEntry({ codec, rate, channels, setup }: SoundTrack): Uint8Array {
  const head = [...zeros(6), ...u16(1), ...zeros(8), ...u16(channels), ...u16(16), ...zeros(4), ...u16(rate), 0, 0];
  if (codec === "opus") {
    // The head of an Opus stream says the same, with its numbers the other way round.
    const v = new DataView(setup.buffer, setup.byteOffset);
    return box("Opus", head, box("dOps", u8(0), u8(setup[9]!), u16(v.getUint16(10, true)), u32(v.getUint32(12, true)), u16(v.getUint16(16, true)), u8(setup[18] ?? 0)));
  }
  const tag = (id: number, ...inside: Part[]) => { const all = join(inside); return join([[id, 0x80, 0x80, 0x80, all.length], all]); };
  return box("mp4a", head, full("esds", 0, tag(3, u16(2), u8(0), tag(4, [0x40, 0x15, 0, 0, 0], u32(160_000), u32(160_000), tag(5, setup)), tag(6, [2]))));
}

/** Puts pictures encoded as H.264 into an MP4 file. The part that tells where everything lies comes first, so it can start before it is all there. */
export function mp4Of(frames: readonly VideoFrameData[], { width, height, fps, setup, color }: Film, sound: SoundTrack | null = null): Uint8Array {
  const scale = Math.round(fps * 1000);
  const step = 1000;
  const long = frames.length * step;
  const start = box("ftyp", word("isom"), u32(0x200), word("isomiso2avc1mp41"));
  const heard = (at: number): Uint8Array[] => {
    if (!sound) return [];
    const { rate, packets, each } = sound;
    const samples = box("stbl", full("stsd", 0, u32(1), soundEntry(sound)), full("stts", 0, table([[...u32(packets.length), ...u32(each)]])), full("stsc", 0, table([[...u32(1), ...u32(packets.length), ...u32(1)]])),
      full("stsz", 0, u32(0), table(packets.map((p) => u32(p.data.length)))), full("stco", 0, table([u32(at)])));
    const media = box("mdia", full("mdhd", 0, zeros(8), u32(rate), u32(packets.length * each), u16(0x55c4), u16(0)), full("hdlr", 0, zeros(4), word("soun"), zeros(12), word("Limber"), u8(0)),
      box("minf", full("smhd", 0, zeros(4)), box("dinf", full("dref", 0, u32(1), full("url ", 1))), samples));
    return [box("trak", full("tkhd", 3, zeros(8), u32(2), zeros(4), u32(Math.min(long, Math.round((packets.length * each * scale) / rate))), zeros(12), u16(0x100), zeros(2), STRAIGHT, zeros(8)), media)];
  };
  const pictures = frames.reduce((n, f) => n + f.data.length, 0);
  const describe = (at: number) => {
    const avc = box("avc1", zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(24), [0xff, 0xff], box("avcC", setup),
      ...(color ? [box("colr", word("nclx"), u16(color[0]), u16(color[1]), u16(color[2]), u8(color[3] ? 128 : 0))] : []));
    const samples = box("stbl", full("stsd", 0, u32(1), avc), full("stts", 0, table([[...u32(frames.length), ...u32(step)]])),
      full("stss", 0, table(frames.flatMap((f, i) => (f.key ? [u32(i + 1)] : [])))), full("stsc", 0, table([[...u32(1), ...u32(frames.length), ...u32(1)]])),
      full("stsz", 0, u32(0), table(frames.map((f) => u32(f.data.length)))), full("stco", 0, table([u32(at)])));
    const media = box("mdia", full("mdhd", 0, zeros(8), u32(scale), u32(long), u16(0x55c4), u16(0)), full("hdlr", 0, zeros(4), word("vide"), zeros(12), word("Limber"), u8(0)),
      box("minf", full("vmhd", 1, zeros(8)), box("dinf", full("dref", 0, u32(1), full("url ", 1))), samples));
    return box("moov", full("mvhd", 0, zeros(8), u32(scale), u32(long), u32(0x10000), u16(0x100), zeros(10), STRAIGHT, zeros(24), u32(sound ? 3 : 2)),
      box("trak", full("tkhd", 3, zeros(8), u32(1), zeros(4), u32(long), zeros(16), STRAIGHT, u32(width * 65536), u32(height * 65536)), media), ...heard(at + pictures));
  };
  // Where the pictures begin depends on how long the description is, which does not depend on the number in it.
  const size = describe(0).length;
  const loud = sound?.packets.reduce((n, p) => n + p.data.length, 0) ?? 0;
  return join([start, describe(start.length + size + 8), u32(pictures + loud + 8), word("mdat"), ...frames.map((f) => f.data), ...(sound?.packets.map((p) => p.data) ?? [])]);
}
