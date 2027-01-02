import { parseCookies } from "./cookies/parser.js";

export function addRequestHelpers(request) {
  let cookies;
  function readCookies() {
    cookies ??= parseCookies(request.headers.get("cookie"));
    return cookies;
  }
  // Do not parse or expose cookie values when an application enumerates a request.
  Object.defineProperty(request, "cookies", { get: readCookies });
  request.getCookie = (name) => {
    if (typeof name !== "string") throw new TypeError("Expected a cookie name string");
    return readCookies()[name];
  };
  request.get = (name) => request.headers.get(name.toLowerCase())?.[0];
  request.getAll = (name) => [...(request.headers.get(name.toLowerCase()) ?? [])];
  request.is = (type) => {
    const value = request.get("content-type");
    return value !== undefined && value.split(";", 1)[0].trim().toLowerCase() === type.toLowerCase();
  };
}
