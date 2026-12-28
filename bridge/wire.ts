/*
 * What the program that AI apps start and the open app say to each other. Both sides read this file,
 * so it uses nothing that only a page or only Node has.
 */

/** Where the program listens on this computer. The first free one is taken. */
export const PORTS = [5191, 5192, 5193, 5194, 5195] as const;
/** The address of the desktop app's own window. No website can have it. */
export const DESKTOP = "limber://app";
/** Raised when the two sides would no longer understand each other. */
export const SPEAKS = 1;

/** What someone kept in Limber: which list it is in, its id, and when it last changed. */
export interface Mark { readonly table: string; readonly id: string; readonly at: number; /** It was deleted then. */ readonly gone?: true }

/** What the program tells the page. */
export type News =
  | { readonly type: "hello"; readonly apps: readonly string[]; readonly folders: readonly string[]; /** Where this program is, for the steps that connect another AI app. */ readonly program: string; readonly shelf: readonly Mark[]; readonly stage: StageNote | null }
  | { readonly type: "apps"; readonly apps: readonly string[] }
  | { readonly type: "run"; readonly id: string; readonly name: string; readonly settings: unknown; readonly by: string; readonly files: readonly { readonly path: string; readonly size: number }[] }
  | { readonly type: "stop"; readonly id: string }
  | { readonly type: "shelf"; readonly mark: Mark }
  /** The page has to go: another program takes over, or the hidden app is no longer needed. */
  | { readonly type: "bye" };

/** What was on the stage when the app was last closed or an AI last changed it. */
export interface StageNote { readonly at: number; readonly what: string; /** The AI app that made it while Limber was closed, until a person has seen it. */ readonly unseen: string | null }

/** How a run ended, sent before the pictures and files themselves. */
export interface Ending { readonly text: string; readonly failed?: boolean; readonly pictures: number; readonly files: readonly string[] }

/** One message made of a description and pieces of data: how long the description is, the description, the pieces. */
export function pack(head: unknown, parts: readonly Blob[] = []): Blob {
  const text = new TextEncoder().encode(JSON.stringify({ head, sizes: parts.map((p) => p.size) }));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, text.length, true);
  return new Blob([length, text, ...parts]);
}
export function unpack(data: Uint8Array): { head: unknown; parts: Uint8Array[] } {
  const bad = () => new Error("This message is damaged.");
  if (data.length < 4) throw bad();
  const length = new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true);
  if (4 + length > data.length) throw bad();
  const { head, sizes } = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length))) as { head: unknown; sizes: number[] };
  let at = 4 + length;
  const parts = sizes.map((size) => {
    if (!Number.isInteger(size) || size < 0 || at + size > data.length) throw bad();
    at += size;
    return data.subarray(at - size, at);
  });
  return { head, parts };
}

/** Reads a stream of `data:` lines and hands over each message. */
export async function listen(body: ReadableStream<Uint8Array>, each: (news: News) => void): Promise<void> {
  const reader = body.getReader();
  const words = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + words.decode(value, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const line of lines) if (line.startsWith("data: ")) each(JSON.parse(line.slice(6)) as News);
  }
}

export const hex = (bytes: ArrayBuffer | Uint8Array): string => [...new Uint8Array(bytes as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
/** What a program proves with. It names its port, so nobody on another port can pass the question on and use the answer. */
export const helloWord = (port: number, nonce: string): string => `hello ${port} ${nonce}`;
/** What proves that someone knows a key, without saying it. */
export async function proofOf(key: string, word: string): Promise<string> {
  const text = new TextEncoder();
  const made = await crypto.subtle.importKey("raw", text.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", made, text.encode(word)));
}
