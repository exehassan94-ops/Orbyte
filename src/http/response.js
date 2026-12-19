import { serializeResponse, serializeUtf8 } from "./serializer.js";

const MEDIA_TYPE = /^[A-Za-z0-9!#$&^_.+-]+\/[A-Za-z0-9!#$&^_.+-]+$/;

function format(body, type, { status = 200, headers = {}, method, close, contentType = type } = {}) {
  if (!headers || typeof headers !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(headers))) {
    throw new TypeError("Expected a plain response headers object");
  }
  if (Object.keys(headers).some((name) => name.toLowerCase() === "content-type")) {
    throw new TypeError("The response helper controls Content-Type");
  }
  const serialize = typeof body === "string" ? serializeUtf8 : serializeResponse;
  return serialize({
    status, method, close, body,
    headers: type ? { "Content-Type": contentType, ...headers } : headers,
  });
}

export function text(value, options) {
  if (typeof value !== "string") throw new TypeError("Expected a string body");
  return format(value, "text/plain; charset=utf-8", options);
}

export function html(markup, options) {
  if (typeof markup !== "string") throw new TypeError("Expected a string body");
  return format(markup, "text/html; charset=utf-8", options);
}

export function json(value, options) {
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError("Value has no JSON representation");
  return format(encoded, "application/json", options);
}

export function binary(bytes, type = "application/octet-stream", options) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError("Expected a Buffer body");
  if (typeof type !== "string" || !MEDIA_TYPE.test(type)) {
    throw new TypeError("Expected a media type such as image/png");
  }
  return format(bytes, type, options);
}

export function empty({ status = 204, ...options } = {}) {
  return format(Buffer.alloc(0), null, { status, ...options });
}
