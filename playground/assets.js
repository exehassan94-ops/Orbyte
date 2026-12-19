import { pages } from "./pages.js";
import manifest from "../package.json" with { type: "json" };

export const copiedAssets = [
  "assets/brand/orbyte-banner.png",
  "assets/brand/orbyte-favicon.png",
  "google970fbb28caf0d059.html",
  "styles.css", "assets/brand/mark.svg", "assets/server.svg", "assets/cursor.svg", "LICENSE.txt",
];

// A previous build or a stray file in dist must never become a public URL.
const published = new Set([
  ...copiedAssets, "app.js", "notices.txt", "robots.txt", "sitemap.xml",
].map(file => "/" + file));
export const redirects = new Map();
for (const { path } of pages) {
  published.add(path);
  redirects.set(path + "index.html", path);
  if (path !== "/") redirects.set(path.slice(0, -1), path);
}

export function isPublished(path) {
  return published.has(path);
}

const homepage = new URL(manifest.homepage);

// Only registered pages move. Verification files and assets stay available.
export function movedPage(path, query, authority = "") {
  const target = redirects.get(path) ?? path;
  if (!pages.some(page => page.path === target)) return null;
  // The parser validates Host. Ignore the port and optional DNS root dot.
  const hostname = authority.replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase();
  if (hostname === homepage.hostname) return null;
  return new URL(target, homepage).href + (query == null ? "" : "?" + query);
}
