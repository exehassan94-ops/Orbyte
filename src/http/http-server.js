import { listenTcp } from "../transport/tcp-server.js";
import { readRequests } from "./request-listener.js";
import { RequestParseError } from "./parser/request-parser.js";
import { binary, empty, html, json, text } from "./response.js";
import { serializeHead } from "./serializer.js";
import { streamFile } from "../static/file-stream.js";

function errorStatus(code) {
  switch (code) {
    case "BODY_TOO_LARGE": return 413;
    case "LINE_TOO_LONG": return 414;
    case "HEADERS_TOO_LARGE":
    case "TOO_MANY_FIELDS": return 431;
    case "UNSUPPORTED_TRANSFER_ENCODING": return 501;
    case "UNSUPPORTED_VERSION": return 505;
    default: return 400;
  }
}


async function respond(handler, request) {
  const { method, close } = request;
  let response;
  let selectedStatus;
  const fields = new Map();

  function mergeHeaders(headers = {}) {
    if (!fields.size) return headers;
    if (!headers || typeof headers !== "object" ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(headers))) {
      throw new TypeError("Expected a plain response headers object");
    }
    const merged = Object.assign(Object.create(null), headers);
    for (const [key, [name, value]] of fields) {
      const existing = Object.keys(merged).find((field) => field.toLowerCase() === key);
      if (!existing) merged[name] = value;
      else if (key === "vary") merged[existing] += ", " + value;
      else throw new Error("Duplicate response header: " + name);
    }
    return merged;
  }

  function prepare(format, args, options = {}) {
    if (response) throw new Error("Only one response is allowed");
    const settings = { ...options, method };
    settings.headers = mergeHeaders(settings.headers);
    if (selectedStatus !== undefined && settings.status === undefined) {
      settings.status = selectedStatus;
    }
    if (settings.status < 200) throw new RangeError("Expected a final status");
    if (close) settings.close = true;
    const wire = format(...args, settings);
    response = { wire, close: settings.close };
  }

  const reply = {
    get prepared() { return response !== undefined; },
    setHeader(name, value) {
      if (response) throw new Error("Response already prepared");
      if (typeof name !== "string" || typeof value !== "string") {
        throw new TypeError("Expected a header name and value");
      }
      const key = name.toLowerCase();
      if (key === "vary" && fields.has(key)) value = fields.get(key)[1] + ", " + value;
      fields.set(key, [name, value]);
      return reply;
    },
    status(code) {
      if (response) throw new Error("Response already prepared");
      if (!Number.isInteger(code) || code < 200 || code > 599) {
        throw new RangeError("Expected a final HTTP status from 200 to 599");
      }
      selectedStatus = code;
      return reply;
    },
    send(value, options) {
      if (typeof value === "string") return reply.text(value, options);
      if (Buffer.isBuffer(value)) return reply.binary(value, undefined, options);
      if (value === undefined) return reply.empty(options);
      return reply.json(value, options);
    },
    text: (value, options) => prepare(text, [value], options),
    html: (value, options) => prepare(html, [value], options),
    json: (value, options) => prepare(json, [value], options),
    binary: (bytes, type, options) => prepare(binary, [bytes, type], options),
    empty: (options) => prepare(empty, [], options),
    file(file, length, headers) {
      if (response) throw new Error("Only one response is allowed");
      const wire = serializeHead({ method, length, headers: mergeHeaders(headers), close });
      response = { wire, close, file, length: method === "HEAD" ? 0 : length };
    },
  };
  try {
    await handler(request, reply);
    if (!response) throw new Error("Missing response");
    return response;
  } catch (error) {
    await response?.file?.close();
    throw error;
  }
}

// Waiting for the write callback bounds outstanding writes to one per socket.
function write(socket, wire) {
  return new Promise((resolve, reject) => {
    socket.write(wire, (error) => error ? reject(error) : resolve());
  });
}

export async function listenHttp({ onRequest, limits, logger = console, ...transport } = {}) {
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");
  return listenTcp({
    ...transport,
    logger,
    allowHalfOpen: true,
    async onConnection(socket) {
      try {
        for await (const request of readRequests(socket, limits)) {
          let response;
          try {
            response = await respond(onRequest, request);
          } catch {
            logger.error("[Orbyte] Request handler failed");
            response = { wire: empty({ status: 500, close: true }), close: true };
          }
          try {
            if (socket.destroyed) return;
            await write(socket, response.wire);
            if (response.file && response.length) {
              await streamFile(response.file, response.length, (chunk) => write(socket, chunk));
            }
          } finally {
            await response.file?.close();
          }
          if (response.close) break;
        }
      } catch (error) {
        if (!(error instanceof RequestParseError) || socket.destroyed) throw error;
        await write(socket, empty({ status: errorStatus(error.code), close: true }));
      }
      // Flush the final response even when the client already sent FIN.
      if (!socket.destroyed) socket.destroySoon();
    },
  });
}
