import { extname } from "node:path";

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".htm", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json"],
  [".txt", "text/plain"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".avif", "image/avif"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
  [".wasm", "application/wasm"],
  [".woff", "font/woff"],
  [".mp4", "video/mp4"],
  [".pdf", "application/pdf"],
  [".xml", "application/xml"],
  [".webmanifest", "application/manifest+json"],
  [".woff2", "font/woff2"],
]);

export function mimeType(filename) {
  return types.get(extname(filename).toLowerCase()) ?? "application/octet-stream";
}
