import { runHandler } from "./handler-deadline.js";
import { binary, empty, html, json, text } from "./response.js";
import { serializeHead, serializeStreamHead } from "./serializer.js";
import { prepareStream } from "./response-stream.js";
import { addRequestHelpers } from "./request.js";
import { serializeCookie } from "./cookies/serializer.js";
import { upload } from "./upload.js";

export const beginErrorResponse = Symbol("beginErrorResponse");

export async function respond(handler, request, socket, timeoutMs, controller) {
  request.signal = controller.signal;
  addRequestHelpers(request);
  const { method, close } = request;
  const legacy = request.version === "1.0";
  let response;
  let selectedStatus;
  let cookies;
  const fields = new Map();
  const inherited = new Set();
  let state = "open";

  function requireOpen() {
    controller.signal.throwIfAborted();
    if (state !== "open" || socket.destroyed) throw new Error("Response is no longer open");
  }

  // Getters and toJSON hooks can call reply methods during serialization.
  function commit(build) {
    requireOpen();
    state = "preparing";
    try {
      response = build();
      state = "prepared";
    } catch (error) {
      state = "open";
      throw error;
    }
  }

  function mergeHeaders(headers = {}) {
    if (!fields.size && !cookies) return headers;
    if (!headers || typeof headers !== "object" ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(headers))) {
      throw new TypeError("Expected a plain response headers object");
    }
    const merged = Object.assign(Object.create(null), headers);
    for (const [key, [name, value]] of fields) {
      const existing = Object.keys(merged).find((field) => field.toLowerCase() === key);
      if (!existing) merged[name] = value;
      else if (key === "vary") merged[existing] += ", " + value;
      else if (!inherited.has(key)) throw new Error("Duplicate response header: " + name);
    }
    // Manual fields keep their existing collision rules and precede helper cookies.
    if (cookies) {
      const key = Object.keys(merged).find(name => name.toLowerCase() === "set-cookie");
      if (key === undefined) merged["Set-Cookie"] = cookies;
      else {
        const manual = merged[key];
        merged[key] = Array.isArray(manual) ? [...manual, ...cookies] : [manual, ...cookies];
      }
    }
    return merged;
  }

  function prepare(format, args, options = {}) {
    commit(() => buildBuffered(format, args, options));
  }

  function buildBuffered(format, args, options) {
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
    return { wire, close: settings.close, status: settings.status ?? (format === empty ? 204 : 200) };
  }

  function queueCookie(name, value, options, clear) {
    requireOpen();
    const field = serializeCookie(name, value, options, clear);
    // An options Proxy can run application code during validation.
    requireOpen();
    cookies ??= [];
    cookies.push(field);
    return reply;
  }

  const reply = {
    [beginErrorResponse]() {
      requireOpen();
      for (const key of fields.keys()) {
        if (key === "vary" || key.startsWith("access-control-")) inherited.add(key);
        else fields.delete(key);
      }
      cookies = undefined;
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
    cookie(name, value, options) {
      return queueCookie(name, value, options, false);
    },
    clearCookie(name, options) {
      return queueCookie(name, "", options, true);
    },
    setHeader(name, value) {
      requireOpen();
      if (typeof name !== "string" || typeof value !== "string") {
        throw new TypeError("Expected a header name and value");
      }
      const key = name.toLowerCase();
      if (key === "vary" && fields.has(key)) value = fields.get(key)[1] + ", " + value;
      inherited.delete(key);
      fields.set(key, [name, value]);
      return reply;
    },
    status(code) {
      requireOpen();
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
    stream(source, options = {}) {
      commit(() => {
        const { status = selectedStatus ?? 200, headers, length } = options;
        const wire = serializeStreamHead({
          status, method, length, close, headers: mergeHeaders(headers),
        }, legacy);
        if (source === request[upload]?.stream && source !== undefined) {
          throw new TypeError("Consume the request body before streaming a response");
        }
        const stream = prepareStream(source);
        const chunked = !legacy && length === undefined;
        return { wire, status, close, stream, chunked, length, headOnly: method === "HEAD" };
      });
    },
    file(file, length, headers, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(offset + length)) {
        throw new RangeError("Invalid file offset or length");
      }
      commit(() => {
        const status = selectedStatus ?? 200;
        const wire = serializeHead({ status, method, length, headers: mergeHeaders(headers), close });
        return { wire, close, status, file, offset, length: method === "HEAD" ? 0 : length };
      });
    },
  };
  try {
    await runHandler(handler, request, reply, socket, controller, timeoutMs);
    if (request[upload]?.error) throw request[upload].error;
    if (!response) throw new Error("Missing response");
    response.stream?.check();
    return response;
  } catch (error) {
    state = "failed";
    response?.stream?.dispose();
    await response?.file?.close();
    throw error;
  } finally {
    if (state !== "failed") state = "sealed";
  }
}
