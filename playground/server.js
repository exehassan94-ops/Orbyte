import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { createServer } from "../src/index.js";
import { createStaticHandler } from "../src/static/static-server.js";
import { websiteConfig } from "./listener.js";
import { isPublished, movedPage, redirects } from "./assets.js";

// Render builds the site before startup. Local previews rebuild on each launch.
const { buildOnStart, host, port } = websiteConfig(process.env, process.argv[2]);
if (buildOnStart) await import("./build.js");

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const missing = await readFile(new URL("./dist/404.html", import.meta.url), "utf8");
const home = await readFile(new URL("./dist/index.html", import.meta.url), "utf8");
// Only allow bundles referenced by this build, even if older files remain.
const bundleLinks = /(?:src|href)="(\/bundles\/(?:app|missing|styles)-([a-f0-9]{24})\.(?:js|css))"/g;
const bundles = new Map(Array.from((home + missing).matchAll(bundleLinks), m => [m[1], m[2]]));
const serve = await createStaticHandler(root, {
  immutable(path, digest) {
    return bundles.get(path) === digest.slice(0, 24);
  },
});
const app = createServer({
  host, port, limits: { maxBodyBytes: 0 },
  maxRequestsPerConnection: 100, requestTimeoutMs: 10000, idleTimeoutMs: 10000,
});
app.use((req, res) => {
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; " +
    "form-action 'none'; connect-src 'none'; frame-src 'none'; worker-src 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  if (process.env.RENDER === "true") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
    const location = movedPage(req.path, req.rawQuery, req.headers.get("host")?.[0]);
    if (location) return res.empty({ status: 301, headers: { Location: location } });
  }
  const canonical = redirects.get(req.path);
  if (canonical) {
    return res.redirect(canonical + (req.rawQuery == null ? "" : "?" + req.rawQuery), 308);
  }
  if (!isPublished(req.path) && !bundles.has(req.path)) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    return res.html(missing, { status: 404 });
  }
  if (req.path.endsWith(".html") || ["/LICENSE.txt", "/notices.txt"].includes(req.path)) {
    res.setHeader("X-Robots-Tag", "noindex");
  }
  return serve(req, res);
});
await app.listen();
process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
