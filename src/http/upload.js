import { Readable } from "node:stream";
import { RequestParseError } from "./parser/request-parser.js";

export const upload = Symbol("upload");
const BLOCK = 64 * 1024;

// The parser is synchronous. Collect at most one input block, even if it
// contains thousands of tiny chunks. Never expose bytes from the next request.
export function createUpload(parser, source, connection, send) {
  let output;
  let length;
  function emit(bytes, start, count) {
    output ??= Buffer.alloc(Math.min(bytes.length, BLOCK));
    bytes.copy(output, length, start, start + count);
    length += count;
  }

  function attach(result) {
    const state = { complete: false, error: undefined };
    const { request } = result;
    request[upload] = state;
    function checkActive() {
      request.signal.throwIfAborted();
      if (connection.expired) throw new Error("Upload expired or disconnected");
    }
    async function* consume() {
      try {
        checkActive();
        if (parser.needsContinue) await send(Buffer.from("HTTP/1.1 100 Continue\r\n\r\n"));
        let input = result.remainder;
        result.remainder = Buffer.alloc(0);
        while (!state.complete) {
          if (!input.length) {
            const part = await source.next();
            checkActive();
            if (state.stream.destroyed) return;
            if (part.done) {
              parser.end();
              return;
            }
            input = part.value;
          }
          checkActive();
          if (state.stream.destroyed) return;
          const block = input.subarray(0, BLOCK);
          length = 0;
          output = undefined;
          const parsed = parser.push(block, emit);
          if (parsed) {
            result.remainder = input.subarray(block.length - parsed.remainder.length);
            state.complete = true;
            connection.processing();
          } else {
            input = input.subarray(block.length);
          }
          if (length) yield output.subarray(0, length);
        }
      } catch (error) {
        if (error instanceof RequestParseError) state.error = error;
        throw error;
      } finally {
        output = undefined;
      }
    }
    state.stream = Readable.from(consume(), { objectMode: false, highWaterMark: 1 });
    // A consumer can use data events without an error listener. Surface
    // parser failures at the HTTP boundary even in that case.
    state.stream.on("error", error => {
      if (error instanceof RequestParseError) state.error = error;
    });
    request.stream = state.stream;
    return state;
  }

  return { emit, attach };
}
