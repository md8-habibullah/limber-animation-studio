/** Puts numbers and the text that describes them into one GLB file. */
export function packGlb(json: object, bin: Uint8Array): Uint8Array {
  const pad = (data: Uint8Array, by: number) => { const out = new Uint8Array(Math.ceil(data.length / 4) * 4).fill(by); out.set(data); return out; };
  const [text, numbers] = [pad(new TextEncoder().encode(JSON.stringify(json)), 0x20), pad(bin, 0)];
  const out = new Uint8Array(12 + 8 + text.length + 8 + numbers.length);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, text.length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.set(text, 20);
  view.setUint32(20 + text.length, numbers.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(numbers, 28 + text.length);
  return out;
}
