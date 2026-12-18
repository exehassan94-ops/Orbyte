import { constants } from "node:buffer";
import { ChunkDecoder } from "./chunk-decoder.js";
import { BodyError } from "./body-error.js";

export { BodyError };

function requestLength(headers, limit) {
  if (!headers.has("content-length")) return 0;

  const values = headers.get("content-length");
  if (!Array.isArray(values) || values.length !== 1 ||
      typeof values[0] !== "string" || !/^[0-9]+$/.test(values[0])) {
    throw new BodyError("INVALID_CONTENT_LENGTH");
  }
  const length = Number(values[0]);
  if (!Number.isSafeInteger(length) || length > limit) {
    throw new BodyError("BODY_TOO_LARGE");
  }
  return length;
}

export class BodyParser {
  #decoder;
  #expected;
  #received = 0;
  #bytes = Buffer.alloc(0);
  #closed = false;

  constructor(headers, { maxBodyBytes = 1024 * 1024 } = {}) {
    if (!(headers instanceof Map)) throw new TypeError("Expected HeaderParser headers");
    if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 0 ||
        maxBodyBytes > constants.MAX_LENGTH) {
      throw new RangeError("maxBodyBytes must be a valid buffer length");
    }
    if (headers.has("transfer-encoding")) {
      if (headers.has("content-length")) throw new BodyError("AMBIGUOUS_FRAMING");
      const values = headers.get("transfer-encoding");
      if (!Array.isArray(values) || values.length !== 1 ||
          typeof values[0] !== "string" || values[0].toLowerCase() !== "chunked") {
        throw new BodyError("UNSUPPORTED_TRANSFER_ENCODING");
      }
      this.#decoder = new ChunkDecoder(maxBodyBytes);
    } else {
      this.#expected = requestLength(headers, maxBodyBytes);
    }
  }

  get pending() {
    return !this.#closed && (!!this.#decoder || this.#received < this.#expected);
  }

  push(chunk, emit) {
    if (this.#closed) throw new BodyError("PARSER_CLOSED");
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a Buffer");

    if (this.#decoder) {
      this.#closed = true;
      const result = this.#decoder.push(chunk, emit);
      if (!result) this.#closed = false;
      return result;
    }

    const take = Math.min(chunk.length, this.#expected - this.#received);
    const needed = this.#received + take;
    if (emit) {
      if (take) emit(chunk, 0, take);
    } else if (needed > this.#bytes.length) {
      // Grow geometrically for fragmented reads, capped at the declared length.
      const capacity = Math.max(needed, this.#bytes.length * 2);
      const next = Buffer.alloc(Math.min(capacity, this.#expected));
      this.#bytes.copy(next, 0, 0, this.#received);
      this.#bytes = next;
    }
    if (!emit) chunk.copy(this.#bytes, this.#received, 0, take);
    this.#received = needed;
    if (needed < this.#expected) return null;

    this.#closed = true;
    return { body: this.#bytes, remainder: chunk.subarray(take) };
  }

  end() {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#decoder || this.#received < this.#expected) throw new BodyError("INCOMPLETE_BODY");
  }
}
