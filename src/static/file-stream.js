const CHUNK_BYTES = 64 * 1024;

// The writer must finish with each view before the buffer can be reused.
export async function streamFile(file, length, write, start = 0) {
  const chunk = Buffer.alloc(Math.min(length, CHUNK_BYTES));
  let offset = 0;
  while (offset < length) {
    const count = Math.min(chunk.length, length - offset);
    const { bytesRead } = await file.read(chunk, 0, count, start + offset);
    if (!bytesRead) throw new Error("Static file ended before Content-Length");
    await write(chunk.subarray(0, bytesRead));
    offset += bytesRead;
  }
}
