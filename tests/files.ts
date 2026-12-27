// GLTFExporter reads blobs with the browser's FileReader, which Node does not have.
globalThis.FileReader ??= class {
  result: ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((b) => { this.result = b; this.onloadend?.(); });
  }
} as unknown as typeof FileReader;
// three.js tells how far a file has loaded with this one.
globalThis.ProgressEvent ??= class extends Event {} as unknown as typeof ProgressEvent;
export {};
