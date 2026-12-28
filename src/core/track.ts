/** Sound as an encoder gives it, to be put into a video file. */
export interface SoundTrack {
  readonly codec: "aac" | "opus";
  readonly rate: number;
  readonly channels: number;
  /** What a player needs to know first: the AAC setup, or the head of an Opus stream. */
  readonly setup: Uint8Array;
  readonly packets: readonly { readonly data: Uint8Array; /** Milliseconds from the start. */ readonly at: number }[];
  /** Samples in each packet, counted at `rate`. */
  readonly each: number;
}
