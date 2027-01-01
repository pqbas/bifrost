import { zipStoredBytes } from "@bifrost/shared";

export function zipStored(files: Array<{ name: string; content: string }>): Blob {
  const encoder = new TextEncoder();
  const bytes = zipStoredBytes(files.map((f) => ({ name: encoder.encode(f.name), data: encoder.encode(f.content) })));
  return new Blob([bytes as BlobPart], { type: "application/zip" });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
