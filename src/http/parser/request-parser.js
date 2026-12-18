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
  needsContinue = false;
  #options;
  #stage;
  #request;
  #closed = false;

  constructor(options = {}) {
    this.#options = { ...options };
  }

  get readingBody() {
    return this.#stage instanceof BodyParser;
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
  push(chunk, emit) {
    this.needsContinue = false;
    if (this.#closed) throw new RequestParseError(new RequestLineError("PARSER_CLOSED"));
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected a Buffer");
    let waitingForContinue = false;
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
        this.#stage = new HeaderParser(this.#options, line.version === "1.1");
        chunk = remainder;
      }
      if (this.#stage instanceof HeaderParser) {
        const section = this.#stage.push(chunk);
        if (!section) return null;
        if (this.#request.authority) section.headers.set("host", [this.#request.authority]);
        this.#request.headers = section.headers;
        const legacy = this.#request.version === "1.0";
        if (legacy && section.headers.has("transfer-encoding")) {
          throw new HeaderError("INVALID_TRANSFER_ENCODING");
        }
        this.#request.close = shouldClose(section.headers) || legacy;
        const expectations = section.headers.get("expect");
        if (expectations && !expectations.every(value =>
          value.split(",").every(item => /^[ \t]*100-continue[ \t]*$/i.test(item)))) {
          throw new HeaderError("UNSUPPORTED_EXPECTATION");
        }
        this.#stage = new BodyParser(section.headers, this.#options);
        chunk = section.remainder;
        // Only signal after validating framing and declared body length.
        // RFC 9110 §10.1.1 requires ignoring 100-continue for HTTP/1.0.
        waitingForContinue = !legacy && !!expectations && !chunk.length;
        if (emit && this.#stage.pending) {
          this.needsContinue = waitingForContinue;
          this.#request.trailers = new Map();
          return { request: this.#request, remainder: chunk, streaming: true };
        }
      }
      // Even an empty remainder completes a zero-length body.
      const result = this.#stage.push(chunk, emit);
      if (!result) {
        this.needsContinue = waitingForContinue;
        return null;
      }
      const request = this.#request;
      if (!emit || !request.trailers) request.body = result.body;
      request.trailers = result.trailers ?? new Map();
      this.#stage = this.#request = undefined;
      this.#closed = request.close;
      return { request, remainder: result.remainder };
    } catch (error) {
      this.#fail(error);
    }
  }

  end() {
    this.needsContinue = false;
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#stage?.end();
    } catch (error) {
      this.#fail(error);
    }
  }
}
