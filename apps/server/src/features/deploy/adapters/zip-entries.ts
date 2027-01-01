import { inflateRawSync } from "node:zlib";

const END_SIGNATURE = 0x06054b50;
const END_SIZE = 22;
const TRAILING_TEXT_MAX = 0xffff;
const CENTRAL_SIGNATURE = 0x02014b50;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
const STORED = 0;
const DEFLATED = 8;

function endOfDirectory(zip: Buffer): number {
  const first = Math.max(0, zip.length - END_SIZE - TRAILING_TEXT_MAX);
  for (let at = zip.length - END_SIZE; at >= first; at--) if (zip.readUInt32LE(at) === END_SIGNATURE) return at;
  throw new Error("not a zip file");
}

function contentOf(zip: Buffer, centralAt: number): Buffer {
  const method = zip.readUInt16LE(centralAt + 10);
  const size = zip.readUInt32LE(centralAt + 20);
  const localAt = zip.readUInt32LE(centralAt + 42);
  const start = localAt + LOCAL_SIZE + zip.readUInt16LE(localAt + 26) + zip.readUInt16LE(localAt + 28);
  const packed = zip.subarray(start, start + size);
  if (method === STORED) return packed;
  if (method === DEFLATED) return inflateRawSync(packed);
  throw new Error("unsupported zip compression");
}

export function readZipEntries(zip: Buffer, names: readonly string[]): Map<string, Buffer> {
  const end = endOfDirectory(zip);
  const found = new Map<string, Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== CENTRAL_SIGNATURE) throw new Error("broken zip directory");
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + CENTRAL_SIZE, at + CENTRAL_SIZE + nameLength);
    if (names.includes(name)) found.set(name, contentOf(zip, at));
    at += CENTRAL_SIZE + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return found;
}
