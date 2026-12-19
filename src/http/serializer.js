import { STATUS_CODES } from "./status-codes.js";

const TOKEN = /^[!#$%&'*+.^_|\x60~0-9A-Za-z-]+$/;
const MANAGED = new Set([
  "date", "content-length", "transfer-encoding", "trailer", "connection", "keep-alive", "upgrade",
]);

function appendHeaders(lines, headers, status) {
  if (!headers || typeof headers !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(headers))) {
    throw new TypeError("Expected a plain response headers object");
  }

  const seen = new Set();
  let multipart = false;
  const required = status === 401 ? "www-authenticate" : status === 407 ? "proxy-authenticate" : null;
  for (const [name, value] of Object.entries(headers)) {
    if (!TOKEN.test(name)) throw new TypeError("Invalid response header name");
    const key = name.toLowerCase();
    if (MANAGED.has(key)) throw new TypeError("Reserved response header: " + name);
    if (seen.has(key)) throw new TypeError("Duplicate response header: " + name);
    seen.add(key);

    // Each cookie requires its own field line, never a comma-joined list.
    const values = key === "set-cookie" && Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (typeof item !== "string" || /[^\t\x20-\x7e]/.test(item)) {
        throw new TypeError("Invalid response header value for " + name);
      }
      lines.push(name + ": " + item);
      if (key === required && !item.trim()) throw new TypeError("Empty authentication challenge");
      if (key === "content-type") multipart = /^multipart\/byteranges\s*;/i.test(item);
      if (key === "content-range" && !item.trim()) throw new TypeError("Empty Content-Range");
    }
  }
  if (required && !seen.has(required)) throw new TypeError(status + " requires " + required);
  if (status === 405 && !seen.has("allow")) throw new TypeError("405 requires Allow");
  if (status === 206 && multipart === seen.has("content-range")) {
    throw new TypeError("206 requires Content-Range only for a single range");
  }
}

// Fixed-length streams and buffered responses share the same framing rules.
export function serializeHead(options = {}) {
  return buildHead(options, "fixed");
}

export function serializeStreamHead(options, legacy) {
  const { status = 200, length } = options;
  if (status < 200 || [204, 205, 304].includes(status)) {
    throw new RangeError("This status cannot carry a stream");
  }
  if (length !== undefined) return serializeHead(options);
  return legacy
    ? buildHead({ ...options, close: true }, "close")
    : buildHead(options, "chunked");
}

function buildHead({
  status = 200,
  headers = {},
  length,
  method = "GET",
  close = false,
}, framing) {
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new RangeError("Expected an HTTP status from 100 to 599");
  }
  if (typeof method !== "string" || !TOKEN.test(method)) throw new TypeError("Invalid method");
  if (typeof close !== "boolean") throw new TypeError("Expected a boolean close flag");
  if (framing === "fixed" && (!Number.isSafeInteger(length) || length < 0)) {
    throw new RangeError("Invalid byte length");
  }
  if (status === 101 || status === 426 || (method === "CONNECT" && status >= 200 && status < 300)) {
    throw new RangeError("Protocol switching and tunnels are unsupported");
  }

  const omitLength = status < 200 || status === 204 || status === 304;
  if ((omitLength || status === 205) && length) {
    throw new RangeError("This status cannot carry a body");
  }

  const lines = ["HTTP/1.1 " + status + " " + (STATUS_CODES[status] ?? "")];
  lines.push("Date: " + new Date().toUTCString());
  appendHeaders(lines, headers, status);
  if (framing === "chunked") lines.push("Transfer-Encoding: chunked");
  if (framing === "fixed" && !omitLength) lines.push("Content-Length: " + length);
  if (close) lines.push("Connection: close");

  return Buffer.from(lines.join("\r\n") + "\r\n\r\n", "ascii");
}

// Encode directly into the final response. HEAD only needs the byte count.
export function serializeUtf8({ body, method = "GET", ...options }) {
  const length = Buffer.byteLength(body, "utf8");
  const head = serializeHead({ ...options, method, length });
  if (method === "HEAD" || !length) return head;
  const wire = Buffer.allocUnsafe(head.length + length);
  head.copy(wire);
  if (wire.write(body, head.length, "utf8") !== length) {
    throw new Error("Incomplete UTF-8 response");
  }
  return wire;
}

export function serializeResponse({ body = Buffer.alloc(0), method = "GET", ...options } = {}) {
  if (!Buffer.isBuffer(body)) throw new TypeError("Expected a Buffer body");
  const head = serializeHead({ ...options, method, length: body.length });
  // HEAD advertises the equivalent GET length but ends at the header boundary.
  if (method === "HEAD" || !body.length) return head;
  return Buffer.concat([head, body]);
}
