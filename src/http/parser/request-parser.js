import { RequestLineParser, RequestLineError } from "./request-line.js";
import { HeaderParser, HeaderError } from "./header-parser.js";
import { BodyParser, BodyError } from "./body-parser.js";

export class RequestParseError extends Error {
  constructor(cause) {
    super(cause.code, { cause });
    this.name = "RequestParseError";
    this.code = cause.code;
  }
}

function shouldClose(headers) {
  let close = false;
  for (const value of headers.get("connection") ?? []) {
    for (const item of value.split(",")) {
      if (/^[ \t]*$/.test(item)) continue;
      const match = /^[ \t]*([!#$%&'*+.^_|\x60~0-9A-Za-z-]+)[ \t]*$/.exec(item);
      if (!match) throw new HeaderError("INVALID_CONNECTION");
      const token = match[1].toLowerCase();
      // Intermediaries may strip fields named by Connection.
      if (token === "host" || token === "content-length" || token === "transfer-encoding") {
        throw new HeaderError("INVALID_CONNECTION");
      }
      if (token === "close") close = true;
    }
  }
  return close;
}

export class RequestParser {
  #options;
  #stage;
  #request;
  #closed = false;

  constructor(options = {}) {
    this.#options = { ...options };
  }

  #fail(error) {
    this.#closed = true;
    this.#stage = this.#request = undefined;
    if (error instanceof RequestLineError || error instanceof HeaderError || error instanceof BodyError) {
      throw new RequestParseError(error);
    }
    throw error;
  }

  // Return at most one request. The caller controls when to consume the remainder.
  push(chunk) {
    if (this.#closed) throw new RequestParseError(new RequestLineError("PARSER_CLOSED"));
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a Buffer");
    try {
      this.#stage ??= new RequestLineParser(this.#options);
      if (this.#stage instanceof RequestLineParser) {
        const line = this.#stage.push(chunk);
        if (!line) return null;
        const { remainder, query, ...fields } = line;
        this.#request = {
          ...fields,
          rawQuery: query,
          query: new URLSearchParams(query === null ? "" : "?" + query),
        };
        this.#stage = new HeaderParser(this.#options);
        chunk = remainder;
      }
      if (this.#stage instanceof HeaderParser) {
        const section = this.#stage.push(chunk);
        if (!section) return null;
        this.#request.headers = section.headers;
        this.#request.close = shouldClose(section.headers);
        // This engine does not send interim responses. Never wait for a
        // body while the sender may be waiting for 100 Continue.
        if (section.headers.has("expect")) throw new HeaderError("UNSUPPORTED_EXPECTATION");
        this.#stage = new BodyParser(section.headers, this.#options);
        chunk = section.remainder;
      }
      // Even an empty remainder completes a zero-length body.
      const result = this.#stage.push(chunk);
      if (!result) return null;
      const request = this.#request;
      request.body = result.body;
      request.trailers = result.trailers ?? new Map();
      this.#stage = this.#request = undefined;
      this.#closed = request.close;
      return { request, remainder: result.remainder };
    } catch (error) {
      this.#fail(error);
    }
  }

  end() {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#stage?.end();
    } catch (error) {
      this.#fail(error);
    }
  }
}
