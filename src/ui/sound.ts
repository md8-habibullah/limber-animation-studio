import type { SoundTrack } from "../core/track";
import type { KeptMedia } from "./media";

const RATE = 48_000;
/** The sound as it is heard while the frames of a film go by, `times` over. */
export async function soundFor(kept: KeptMedia, buffer: AudioBuffer, from: number, frames: number, fps: number, times: number): Promise<AudioBuffer> {
  const once = frames / fps;
  const room = new OfflineAudioContext(2, Math.max(1, Math.round(once * times * RATE)), RATE);
  const gain = new GainNode(room, { gain: kept.volume ?? 1 });
  gain.connect(room.destination);
  for (let n = 0; n < times; n++) {
    // It starts over with the animation, and where it has begun already, in its middle.
    const at = (kept.at - from) / fps;
    const node = new AudioBufferSourceNode(room, { buffer });
    node.connect(gain);
    const into = Math.max(0, -at);
    const start = Math.max(0, at);
    if (into < buffer.duration && start < once) node.start(n * once + start, into, once - start);
  }
  return room.startRendering();
}

/** Encodes it for the file. Not every browser can make AAC, and Opus fits both kinds of video. */
export async function encodeSound(buffer: AudioBuffer, file: "mp4" | "webm"): Promise<SoundTrack | null> {
  if (!("AudioEncoder" in window)) return null;
  const { numberOfChannels: channels, sampleRate: rate, length } = buffer;
  for (const [codec, name] of [...(file === "mp4" ? [["aac", "mp4a.40.2"] as const] : []), ["opus", "opus"] as const]) {
    const set: AudioEncoderConfig = { codec: name, sampleRate: rate, numberOfChannels: channels, bitrate: 160_000 };
    if (!(await AudioEncoder.isConfigSupported(set).catch(() => null))?.supported) continue;
    const packets: { data: Uint8Array; at: number }[] = [];
    let setup: Uint8Array | null = null;
    let failed: Error | null = null;
    const encoder = new AudioEncoder({
      output: (chunk, about) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        packets.push({ data, at: chunk.timestamp / 1000 });
        const given = about?.decoderConfig?.description;
        if (given && !setup) setup = new Uint8Array(ArrayBuffer.isView(given) ? given.buffer.slice(given.byteOffset, given.byteOffset + given.byteLength) : given.slice(0));
      },
      error: (e) => { failed = e; },
    });
    encoder.configure(set);
    const step = RATE / 10;
    for (let at = 0; at < length && !failed; at += step) {
      const n = Math.min(step, length - at);
      const data = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) data.set(buffer.getChannelData(c).subarray(at, at + n), c * n);
      const piece = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round((at / rate) * 1e6), data });
      encoder.encode(piece);
      piece.close();
    }
    await encoder.flush().catch((e: Error) => { failed = e; });
    if (encoder.state !== "closed") encoder.close();
    if (failed || !packets.length) continue;
    const opusHead = () => { const b = new Uint8Array(19); b.set(new TextEncoder().encode("OpusHead")); b.set([1, channels, 0x38, 0x01], 8); new DataView(b.buffer).setUint32(12, rate, true); return b; };
    const aac = () => new Uint8Array([(2 << 3) | (3 >> 1), ((3 & 1) << 7) | (channels << 3)]);
    return { codec, rate, channels, setup: setup ?? (codec === "opus" ? opusHead() : aac()), packets, each: codec === "aac" ? 1024 : Math.round(((packets[1]?.at ?? packets[0]!.at + 20) - packets[0]!.at) * rate / 1000) };
  }
  return null;
}
