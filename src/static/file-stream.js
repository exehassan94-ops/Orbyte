import { createHash } from "node:crypto";

const CHUNK_BYTES = 64 * 1024;
const snapshots = new WeakMap();

export function blockHash(bytes) {
  return createHash("sha256").update(bytes).digest();
}

// Pin the inventory generation to the open handle across refreshes.
export function bindSnapshot(file, snapshot) {
  snapshots.set(file, snapshot);
}

// The writer must finish with each view before the buffer can be reused.
export async function streamFile(file, length, write, start = 0) {
  const snapshot = snapshots.get(file);
  const chunk = Buffer.alloc(Math.min(snapshot?.size ?? length, CHUNK_BYTES));
  const end = start + length;
  // Ranges verify complete boundary blocks and send only the requested slice.
  let position = snapshot ? start - start % CHUNK_BYTES : start;
  while (position < end) {
    const count = Math.min(chunk.length, (snapshot?.size ?? end) - position);
    if (count <= 0) throw new Error("Static file ended before Content-Length");
    let filled = 0;
    while (filled < count) {
      const { bytesRead } = await file.read(chunk, filled, count - filled, position + filled);
      if (!bytesRead) throw new Error("Static file ended before Content-Length");
      filled += bytesRead;
    }
    const block = chunk.subarray(0, count);
    if (snapshot && !blockHash(block).equals(snapshot.blocks[position / CHUNK_BYTES])) {
      throw new Error("Static file changed during transfer");
    }
    await write(block.subarray(Math.max(0, start - position), Math.min(count, end - position)));
    position += count;
  }
}
