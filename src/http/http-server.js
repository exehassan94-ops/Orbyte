import { log } from "../transport/log.js";
import { HandlerTimeout, runHandler } from "./handler-deadline.js";
import { listenTcp } from "../transport/tcp-server.js";
import { readRequests } from "./request-listener.js";
import { RequestParseError } from "./parser/request-parser.js";
import { binary, empty, html, json, text } from "./response.js";
import { serializeHead } from "./serializer.js";
import { streamFile } from "../static/file-stream.js";
import { addRequestHelpers } from "./request.js";
import { createLifecycle } from "./connection-lifecycle.js";
import { upload } from "./upload.js";
import { resolveConfig } from "../core/config.js";

export const beginErrorResponse = Symbol("beginErrorResponse");

function errorStatus(code) {
  switch (code) {
    case "BODY_TOO_LARGE": return 413;
    case "LINE_TOO_LONG": return 414;
    case "UNSUPPORTED_EXPECTATION": return 417;
    case "HEADERS_TOO_LARGE":
    case "TOO_MANY_FIELDS": return 431;
    case "UNSUPPORTED_TARGET_FORM":
    case "UNSUPPORTED_TRANSFER_ENCODING": return 501;
    case "UNSUPPORTED_VERSION": return 505;
    default: return 400;
  }
}


async function respond(handler, request, socket, timeoutMs, controller) {
  request.signal = controller.signal;
  addRequestHelpers(request);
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
    controller.signal.throwIfAborted();
    if (response) throw new Error("Only one response is allowed");
    const settings = { ...options, method };
    settings.headers = mergeHeaders(settings.headers);
    const type = fields.get("content-type");
    if (type && format !== empty) {
      settings.contentType = type[1];
      delete settings.headers[type[0]];
    }
    if (selectedStatus !== undefined && settings.status === undefined) {
      settings.status = selectedStatus;
    }
    if (settings.status < 200) throw new RangeError("Expected a final status");
    if (close) settings.close = true;
    const wire = format(...args, settings);
    response = { wire, close: settings.close, status: settings.status ?? (format === empty ? 204 : 200) };
  }

  const reply = {
    [beginErrorResponse]() {
      fields.clear();
      selectedStatus = 500;
    },
    get prepared() { return response !== undefined; },
    get statusCode() { return response?.status ?? selectedStatus ?? 200; },
    redirect(location, status = 302) {
      if (typeof location !== "string" || !location.startsWith("/") ||
          location.startsWith("//") || /[\\\x00-\x20\x7f]/.test(location)) {
        throw new TypeError("Expected a local absolute path");
      }
      if (![301, 302, 303, 307, 308].includes(status)) throw new RangeError("Invalid redirect status");
      reply.empty({ status, headers: { Location: location } });
    },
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
    file(file, length, headers, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + length)) {
        throw new RangeError("Invalid file offset or length");
      }
      controller.signal.throwIfAborted();
      if (response) throw new Error("Only one response is allowed");
      const status = selectedStatus ?? 200;
      const wire = serializeHead({ status, method, length, headers: mergeHeaders(headers), close });
      response = { wire, close, status, file, offset, length: method === "HEAD" ? 0 : length };
    },
  };
  try {
    await runHandler(handler, request, reply, socket, controller, timeoutMs);
    if (request[upload]?.error) throw request[upload].error;
    if (!response) throw new Error("Missing response");
    return response;
  } catch (error) {
    await response?.file?.close();
    throw error;
  }
}

const MAX_WRITE_BYTES = 64 * 1024;

// One deadline covers all slices of a buffered write, even for slow readers.
function write(socket, wire, timeoutMs) {
  return new Promise((resolve, reject) => {
    let deadline;
    let settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      socket.off("close", disconnected);
      socket.off("drain", drained);
      if (error) reject(error);
      else resolve();
    }
    function disconnected() {
      finish(new Error("Client disconnected during write"));
    }
    if (socket.destroyed) return disconnected();
    socket.once("close", disconnected);
    if (timeoutMs) {
      deadline = setTimeout(() => {
        // A partial response cannot be replaced with another HTTP status.
        finish(new Error("Response write timed out"));
        socket.destroy();
      }, timeoutMs);
    }
    let offset = 0;
    let waitingForDrain = false;
    let written = false;
    function drained() {
      waitingForDrain = false;
      if (written) writeNext();
    }
    function onWrite(error) {
      if (error) return finish(error);
      written = true;
      if (!waitingForDrain) writeNext();
    }
    function writeNext(error) {
      if (settled) return;
      if (error || offset === wire.length) return finish(error);
      if (socket.destroyed) return disconnected();
      const start = offset;
      offset = Math.min(start + MAX_WRITE_BYTES, wire.length);
      try {
        const part = start === 0 && offset === wire.length ? wire : wire.subarray(start, offset);
        written = false;
        // Either notification can arrive first. Never advance twice.
        waitingForDrain = !socket.write(part, onWrite);
        if (waitingForDrain) socket.once("drain", drained);
      } catch (failure) {
        finish(failure);
      }
    }
    writeNext();
  });
}

export async function listenHttp(options = {}) {
  const {
    onRequest, limits, logger = console, idleTimeoutMs, requestTimeoutMs,
    handlerTimeoutMs, writeTimeoutMs, maxRequestsPerConnection, streamBodies, ...transport
  } = resolveConfig(options);
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");
  const lifecycle = createLifecycle({ idleTimeoutMs, requestTimeoutMs });
  const pending = new Set();
  const server = await listenTcp({
    ...transport,
    logger,
    allowHalfOpen: true,
    onConnection(socket) {
      const task = serve(socket);
      pending.add(task);
      return task.finally(() => pending.delete(task));
    },
  });

  async function serve(socket) {
    const connection = lifecycle.track(socket);
    const send = (bytes) => write(socket, bytes, writeTimeoutMs);
    let served = 0;
    try {
      for await (const request of readRequests(socket, limits, connection, send, streamBodies)) {
        if (++served === maxRequestsPerConnection) request.close = true;
        const legacy = request.version === "1.0";
        const controller = new AbortController();
        let response;
        try {
          response = await respond(onRequest, request, socket, handlerTimeoutMs, controller);
        } catch (error) {
          if (connection.expired) return;
          if (request[upload]?.error) {
            response = { wire: empty({ status: errorStatus(request[upload].error.code), close: true }), close: true };
          } else {
            const timedOut = error instanceof HandlerTimeout;
            log(logger, "error", timedOut ? "[Orbyte] Handler timed out" : "[Orbyte] Request handler failed", error);
            response = { wire: empty({ status: timedOut ? 503 : 500, close: true }), close: true };
          }
        }
        try {
          if (connection.expired) {
            controller.abort(new Error("Connection closed before response"));
            return;
          }
          const active = request[upload];
          active?.stream.destroy();
          connection.writing();
          if (legacy) response.wire.write("HTTP/1.0", 0, "ascii");
          // Shutdown can begin after the handler has prepared the response.
          if ((connection.draining || (active && !active.complete)) && !response.close) {
            response.close = true;
            const split = response.wire.indexOf("\r\n\r\n") + 2;
            await send(response.wire.subarray(0, split));
            await send(Buffer.from("Connection: close\r\n"));
            await send(response.wire.subarray(split));
          } else {
            await send(response.wire);
          }
          if (response.file && response.length) {
            await streamFile(response.file, response.length, send, response.offset);
          }
        } catch (error) {
          controller.abort(error);
          throw error;
        } finally {
          await response.file?.close();
        }
        if (response.close) break;
      }
    } catch (error) {
      if (!(error instanceof RequestParseError) || socket.destroyed) throw error;
      connection.writing();
      await send(empty({ status: errorStatus(error.code), close: true }));
    } finally {
      connection.closing();
    }
    // Flush the final response even when the client already sent FIN.
    if (!socket.destroyed) socket.destroySoon();
  }

  const close = server.close;
  let shutdown;
  server.close = () => {
    lifecycle.drain();
    // Socket close can precede async file cleanup on the forced-close path.
    shutdown ??= close().then(async () => {
      await Promise.allSettled(pending);
    });
    return shutdown;
  };
  return server;
}
