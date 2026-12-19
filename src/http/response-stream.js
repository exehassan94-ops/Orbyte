import { Readable, finished } from "node:stream";
import { setImmediate } from "node:timers/promises";

const END = Buffer.from("0\r\n\r\n");
const CRLF = Buffer.from("\r\n");

// Own the source as soon as the response is prepared, including while the
// handler unwinds. A Readable can fail before the first call to next().
export function prepareStream(source) {
  if (typeof source?.[Symbol.asyncIterator] !== "function") {
    throw new TypeError("Expected an asynchronous response source");
  }
  const iterator = source[Symbol.asyncIterator]();
  if (typeof iterator?.next !== "function") throw new TypeError("Invalid response iterator");
  let failure;
  if (source instanceof Readable) {
    const cleanup = finished(source, { writable: false }, error => {
      failure = error;
      cleanup();
    });
  }
  return {
    iterator,
    done: false,
    check() {
      if (failure) throw failure;
    },
    dispose() {
      if (source instanceof Readable && !source.destroyed) source.destroy();
      if (!this.done) {
        // A generator can still be awaiting application I/O. Never let its
        // return promise block connection shutdown or reject unobserved.
        Promise.resolve().then(() => iterator.return?.()).catch(() => {});
      }
    },
  };
}

// Empty yields are not progress. Keep the same deadline and let timers run.
async function nextBytes(stream, signal) {
  for (;;) {
    signal.throwIfAborted();
    stream.check();
    const item = await stream.iterator.next();
    signal.throwIfAborted();
    if (!item || typeof item !== "object") throw new TypeError("Invalid stream result");
    if (item.done) {
      stream.done = true;
      return null;
    }
    const value = item.value;
    const bytes = typeof value === "string" ? Buffer.from(value) : value;
    if (!(bytes instanceof Uint8Array)) throw new TypeError("Invalid response chunk");
    if (bytes.byteLength) return bytes;
    await setImmediate();
  }
}

async function pull(stream, socket, controller, timeoutMs, report) {
  const cancelled = Promise.withResolvers();
  const disconnect = () => cancelled.reject(new Error("Client disconnected during response"));
  if (socket.destroyed) throw new Error("Response socket closed");
  socket.once("close", disconnect);
  const timer = timeoutMs ? setTimeout(() => {
    cancelled.reject(new Error("Response source timed out"));
    report?.({ type: "timeout", phase: "write" });
  }, timeoutMs) : undefined;
  try {
    return await Promise.race([nextBytes(stream, controller.signal), cancelled.promise]);
  } finally {
    clearTimeout(timer);
    socket.off("close", disconnect);
  }
}

export async function writeStream(response, send, socket, controller, timeoutMs, report) {
  const { stream, chunked } = response;
  let remaining = response.length;
  for (;;) {
    const bytes = await pull(stream, socket, controller, timeoutMs, report);
    if (bytes === null) break;
    if (remaining !== undefined) {
      if (bytes.byteLength > remaining) throw new Error("Stream exceeds Content-Length");
      remaining -= bytes.byteLength;
    }
    if (chunked) await send(Buffer.from(bytes.byteLength.toString(16) + "\r\n"));
    await send(bytes);
    if (chunked) await send(CRLF);
  }
  if (remaining) throw new Error("Stream ended before Content-Length");
  if (chunked) await send(END);
}
