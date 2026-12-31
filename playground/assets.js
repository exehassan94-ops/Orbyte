import { pages } from "./pages.js";
import manifest from "../package.json" with { type: "json" };

export const copiedAssets = [
  "assets/brand/orbyte-banner.png",
  "assets/brand/orbyte-favicon.png",
  "google970fbb28caf0d059.html",
  "BingSiteAuth.xml",
  "assets/brand/mark.svg", "assets/server.svg", "assets/cursor.svg", "LICENSE.txt",
];

// A previous build or a stray file in dist must never become a public URL.
const published = new Set([
  ...copiedAssets, "favicon.ico", "notices.txt", "robots.txt", "sitemap.xml",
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

export function canonicalOrigin(value = manifest.homepage) {
  // Only a bare HTTPS origin is valid. Reject paths before URL normalization.
  if (typeof value !== "string" || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value)) {
    throw new TypeError("Expected ORBYTE_CANONICAL_ORIGIN to be an HTTPS origin");
  }
  const url = new URL(value);
  if (url.port === "0" || url.hostname.length > 253 ||
      url.hostname.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) {
    throw new TypeError("Invalid ORBYTE_CANONICAL_ORIGIN hostname or port");
  }
  return url.origin;
}

export const origin = canonicalOrigin(process.env.ORBYTE_CANONICAL_ORIGIN);
const homepage = new URL(origin);

// Only registered pages move. Verification files and assets stay available.
export function movedPage(path, query, authority = "") {
  const target = redirects.get(path) ?? path;
  if (!pages.some(page => page.path === target)) return null;
  // Host is parser-validated. Only an omitted HTTPS port defaults to 443.
  const port = /:(\d+)$/.exec(authority);
  const hostname = (port ? authority.slice(0, port.index) : authority).replace(/\.$/, "").toLowerCase();
  if (hostname === homepage.hostname && Number(port?.[1] ?? 443) === Number(homepage.port || 443)) return null;
  return new URL(target, homepage).href + (query == null ? "" : "?" + query);
}
