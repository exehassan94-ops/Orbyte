import { validHost } from "./header-parser.js";

const METHOD = /^[!#$%&'*+.^_|\x60~0-9A-Za-z-]+$/;
const TARGET = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2})*$/;

export class RequestLineError extends Error {
  constructor(code) {
    super(code);
    this.name = "RequestLineError";
    this.code = code;
  }
}

function parseLine(line) {
  const fields = line.split(" ");
  if (fields.length !== 3 || fields.includes("")) {
    throw new RequestLineError("INVALID_REQUEST_LINE");
  }
  const [method, target, protocol] = fields;
  if (!METHOD.test(method)) throw new RequestLineError("INVALID_METHOD");
  if (!/^HTTP\/[0-9]\.[0-9]$/.test(protocol)) {
    throw new RequestLineError("INVALID_VERSION");
  }
  if (!protocol.startsWith("HTTP/1.")) throw new RequestLineError("UNSUPPORTED_VERSION");
  // RFC 9110 §6.2: use the highest supported minor version for newer 1.x peers.
  const version = protocol === "HTTP/1.0" ? "1.0" : "1.1";

  if (target === "*" && method === "OPTIONS") {
    return { method, target, version, path: null, query: null };
  }
  if (method === "CONNECT") {
    // A tunnel target must contain an explicit host and port (RFC 9110 §9.3.6).
    if (!validHost(target) || !/:[0-9]+$/.test(target)) {
      throw new RequestLineError("INVALID_TARGET");
    }
    throw new RequestLineError("UNSUPPORTED_TARGET_FORM");
  }
  // Split without URL normalization so static path checks see the original bytes.
  const absolute = /^https?:\/\/([^/?]*)(.*)$/i.exec(target);
  let resource = target;
  if (absolute) {
    if (!validHost(absolute[1])) throw new RequestLineError("INVALID_TARGET");
    resource = absolute[2].startsWith("/") ? absolute[2] : "/" + absolute[2];
  }
  if (!TARGET.test(resource)) throw new RequestLineError("INVALID_TARGET");

  // Preserve encoded delimiters and distinguish a missing query from an empty one.
  const separator = resource.indexOf("?");
  return {
    method,
    target,
    version,
    ...(absolute && { authority: absolute[1] }),
    path: separator < 0 ? resource : resource.slice(0, separator),
    query: separator < 0 ? null : resource.slice(separator + 1),
  };
}

export class RequestLineParser {
  #bytes;
  #limit;
  #length = 0;
  #closed = false;
  #skippedEmptyLine = false;

  constructor({ maxLineBytes = 8192 } = {}) {
    if (!Number.isSafeInteger(maxLineBytes) || maxLineBytes < 2) {
      throw new RangeError("maxLineBytes must include space for CRLF");
    }
    this.#limit = maxLineBytes;
    this.#bytes = Buffer.alloc(Math.min(256, maxLineBytes));
  }

  push(chunk) {
    if (this.#closed) throw new RequestLineError("PARSER_CLOSED");
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a Buffer");

    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      if (this.#length && this.#bytes[this.#length - 1] === 13) {
        if (byte === 10 && this.#length === 1 && !this.#skippedEmptyLine) {
          this.#skippedEmptyLine = true;
          this.#length = 0;
          continue;
        }
        this.#closed = true;
        if (byte !== 10) throw new RequestLineError("INVALID_LINE_ENDING");
        const line = this.#bytes.toString("ascii", 0, this.#length - 1);
        return { ...parseLine(line), remainder: chunk.subarray(i + 1) };
      }
      if (byte !== 13 && (byte < 32 || byte > 126)) {
        this.#closed = true;
        throw new RequestLineError(byte === 10 ? "INVALID_LINE_ENDING" : "INVALID_BYTE");
      }
      // Reserve enough room to finish the line even if CR and LF arrive separately.
      const required = byte === 13 ? 2 : 3;
      if (this.#length + required > this.#limit) {
        this.#closed = true;
        throw new RequestLineError("LINE_TOO_LONG");
      }
      if (this.#length === this.#bytes.length) {
        const next = Buffer.alloc(Math.min(this.#limit, this.#length * 2));
        this.#bytes.copy(next);
        this.#bytes = next;
      }
      this.#bytes[this.#length++] = byte;
    }
    return null;
  }

  end() {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#length) throw new RequestLineError("INCOMPLETE_REQUEST_LINE");
  }
}
