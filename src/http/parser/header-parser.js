import { isIPv6 } from "node:net";

const FIELD_NAME = /^[!#$%&'*+.^_|\x60~0-9A-Za-z-]+$/;

export class HeaderError extends Error {
  constructor(code) {
    super(code);
    this.name = "HeaderError";
    this.code = code;
  }
}

export function validHost(value) {
  const match = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9._~-]+)(?::([0-9]{1,5}))?$/.exec(value);
  if (!match) return false;
  const [, host, port] = match;
  if (port && Number(port) > 65535) return false;
  if (host.startsWith("[")) return isIPv6(host.slice(1, -1));
  return !host.startsWith(".") && !host.includes("..");
}

function trimOWS(line, start = 0) {
  let end = line.length;
  while (start < end && (line[start] === " " || line[start] === "\t")) start++;
  while (end > start && (line[end - 1] === " " || line[end - 1] === "\t")) end--;
  return line.slice(start, end);
}

function validateTransfer(value) {
  if (value === undefined || value.toLowerCase() === "chunked") return;
  const codings = value.toLowerCase().split(",").map(item => trimOWS(item));
  if (codings.pop() !== "chunked" || codings.some(item => !FIELD_NAME.test(item) || item === "chunked")) {
    throw new HeaderError("INVALID_TRANSFER_ENCODING");
  }
  throw new HeaderError("UNSUPPORTED_TRANSFER_ENCODING");
}

export function parseFieldLine(line) {
  if (/[\x00-\x08\x0a-\x1f\x7f]/.test(line)) throw new HeaderError("INVALID_BYTE");
  const colon = line.indexOf(":");
  if (colon <= 0 || !FIELD_NAME.test(line.slice(0, colon))) {
    throw new HeaderError("INVALID_FIELD_NAME");
  }
  const name = line.slice(0, colon).toLowerCase();
  // Only SP and HTAB are optional whitespace. Preserve opaque high bytes.
  return { name, value: trimOWS(line, colon + 1) };
}

function addField(headers, line) {
  const { name, value } = parseFieldLine(line);

  if (name === "host") {
    if (headers.has(name)) throw new HeaderError("DUPLICATE_HOST");
    if (!validHost(value)) throw new HeaderError("INVALID_HOST");
  }
  if (name === "content-length" || name === "transfer-encoding") {
    if (headers.has("content-length") || headers.has("transfer-encoding")) {
      throw new HeaderError("AMBIGUOUS_FRAMING");
    }
    if (name === "content-length" && !/^[0-9]+$/.test(value)) {
      throw new HeaderError("INVALID_CONTENT_LENGTH");
    }
  }

  if (!headers.has(name)) headers.set(name, []);
  headers.get(name).push(value);
}

export class HeaderParser {
  #line;
  #length = 0;
  #remaining;
  #maxFields;
  #count = 0;
  #afterCR = false;
  #closed = false;
  #headers = new Map();
  #requireHost;

  constructor({ maxHeaderBytes = 16384, maxFields = 100 } = {}, requireHost = true) {
    this.#requireHost = requireHost;
    if (!Number.isSafeInteger(maxHeaderBytes) || maxHeaderBytes < 2) {
      throw new RangeError("maxHeaderBytes must allow at least CRLF");
    }
    if (!Number.isSafeInteger(maxFields) || maxFields < 1) {
      throw new RangeError("maxFields must be a positive integer");
    }
    this.#line = Buffer.alloc(Math.min(256, maxHeaderBytes));
    this.#remaining = maxHeaderBytes;
    this.#maxFields = maxFields;
  }

  push(chunk) {
    if (this.#closed) throw new HeaderError("PARSER_CLOSED");
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a Buffer");

    // Reopen only when a partial section needs more bytes.
    this.#closed = true;
    for (let i = 0; i < chunk.length; i++) {
      const byte = chunk[i];
      this.#remaining--;
      if (this.#afterCR) {
        if (byte !== 10) throw new HeaderError("INVALID_LINE_ENDING");
        if (this.#length === 0) {
          if (this.#requireHost && !this.#headers.has("host")) throw new HeaderError("MISSING_HOST");
          // Resolve conflicting framing fields before classifying unsupported codings.
          if (this.#requireHost) validateTransfer(this.#headers.get("transfer-encoding")?.[0]);
          return { headers: this.#headers, remainder: chunk.subarray(i + 1) };
        }
        addField(this.#headers, this.#line.toString("latin1", 0, this.#length));
        this.#length = 0;
        this.#afterCR = false;
      } else if (byte === 13) {
        this.#afterCR = true;
      } else {
        if (byte === 10) throw new HeaderError("INVALID_LINE_ENDING");
        if ((byte < 32 && byte !== 9) || byte === 127) throw new HeaderError("INVALID_BYTE");
        if (this.#length === 0 && ++this.#count > this.#maxFields) {
          throw new HeaderError("TOO_MANY_FIELDS");
        }
        if (this.#length === this.#line.length) {
          // Reuse this capacity for subsequent fields in the same section.
          const next = Buffer.alloc(this.#length + Math.min(this.#length, this.#remaining + 1));
          this.#line.copy(next);
          this.#line = next;
        }
        this.#line[this.#length++] = byte;
      }
      // Reserve the current line terminator and the final empty line.
      const needed = (this.#length ? 2 : 0) + (this.#afterCR ? 1 : 2);
      if (this.#remaining < needed) throw new HeaderError("HEADERS_TOO_LARGE");
    }
    this.#closed = false;
    return null;
  }

  end() {
    if (this.#closed) return;
    this.#closed = true;
    throw new HeaderError("INCOMPLETE_HEADERS");
  }
}
