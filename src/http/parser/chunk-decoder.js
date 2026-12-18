import { BodyError } from "./body-error.js";
import { HeaderError, parseFieldLine } from "./header-parser.js";

const EXTENSION = /[ \t]*;[ \t]*[!#$%&'*+.^_|\x60~0-9A-Za-z-]+(?:[ \t]*=[ \t]*(?:[!#$%&'*+.^_|\x60~0-9A-Za-z-]+|"(?:[\t !#-\x5b\x5d-\x7e\x80-\xff]|\\[\t \x21-\x7e\x80-\xff])*"))?/y;
const FORBIDDEN = new Set([
  "host", "content-length", "transfer-encoding", "connection", "trailer",
  "te", "upgrade", "authorization", "proxy-authorization", "cookie",
  "content-type", "content-encoding", "content-range", "expect",
]);

function chunkSize(line, available) {
  const digits = /^[0-9a-fA-F]+/.exec(line)?.[0];
  if (!digits) throw new BodyError("INVALID_CHUNK_SIZE");

  // Match each complete extension at the current offset, ignoring its value.
  EXTENSION.lastIndex = digits.length;
  while (EXTENSION.lastIndex < line.length) {
    if (!EXTENSION.test(line)) throw new BodyError("INVALID_CHUNK_EXTENSION");
  }
  const size = Number.parseInt(digits, 16);
  if (!Number.isSafeInteger(size) || size > available) throw new BodyError("BODY_TOO_LARGE");
  return size;
}

export class ChunkDecoder {
  #state = "size";
  #line = Buffer.alloc(8192);
  #length = 0;
  #afterCR = false;
  #overhead = 0;
  #remaining = 0;
  #limit;
  #body = Buffer.alloc(0);
  #received = 0;
  #trailers = new Map();
  #fields = 0;

  constructor(limit) {
    this.#limit = limit;
  }

  #addTrailer(line) {
    if (++this.#fields > 100) throw new BodyError("TOO_MANY_TRAILERS");
    try {
      const { name, value } = parseFieldLine(line);
      if (FORBIDDEN.has(name)) throw new BodyError("FORBIDDEN_TRAILER");
      if (!this.#trailers.has(name)) this.#trailers.set(name, []);
      this.#trailers.get(name).push(value);
    } catch (error) {
      if (error instanceof HeaderError) throw new BodyError("INVALID_TRAILER");
      throw error;
    }
  }

  #copyData(input, offset, emit) {
    const count = Math.min(input.length - offset, this.#remaining);
    const needed = this.#received + count;
    if (emit) {
      emit(input, offset, count);
    } else if (needed > this.#body.length) {
      const capacity = Math.min(this.#limit, Math.max(needed, this.#body.length * 2));
      const next = Buffer.alloc(capacity);
      this.#body.copy(next, 0, 0, this.#received);
      this.#body = next;
    }
    if (!emit) input.copy(this.#body, this.#received, offset, offset + count);
    this.#received = needed;
    this.#remaining -= count;
    if (!this.#remaining) this.#state = "delimiter";
    return count;
  }

  push(input, emit) {
    let offset = 0;
    while (offset < input.length) {
      if (this.#state === "data") {
        offset += this.#copyData(input, offset, emit);
        continue;
      }

      const byte = input[offset++];
      if (!this.#afterCR) {
        if (byte === 13) {
          this.#afterCR = true;
          continue;
        }
        if (byte === 10 || this.#state === "delimiter") throw new BodyError("INVALID_CHUNK_CRLF");
        if (this.#length === this.#line.length) throw new BodyError("CHUNK_LINE_TOO_LONG");
        this.#line[this.#length++] = byte;
        continue;
      }
      if (byte !== 10) throw new BodyError("INVALID_CHUNK_CRLF");
      this.#afterCR = false;
      const line = this.#line.toString("latin1", 0, this.#length);
      this.#length = 0;

      if (this.#state === "delimiter") {
        this.#state = "size";
      } else if (this.#state === "size") {
        this.#remaining = chunkSize(line, this.#limit - this.#received);
        // Each non-final chunk consumes at least one body byte. Charge only
        // optional size padding and extensions against the metadata limit.
        this.#charge(line.length - this.#remaining.toString(16).length);
        this.#state = this.#remaining ? "data" : "trailers";
      } else if (line) {
        this.#charge(line.length + 2);
        this.#addTrailer(line);
      } else {
        return {
          body: this.#body.subarray(0, this.#received),
          trailers: this.#trailers,
          remainder: input.subarray(offset),
        };
      }
    }
    return null;
  }

  #charge(bytes) {
    this.#overhead += bytes;
    if (this.#overhead > 65536) throw new BodyError("CHUNK_METADATA_TOO_LARGE");
  }
}
