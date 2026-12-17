export const copiedAssets = [
  "styles.css", "assets/brand/mark.svg", "assets/server.svg", "assets/cursor.svg", "LICENSE.txt",
];

// A previous build or a stray file in dist must never become a public URL.
const published = new Set([...copiedAssets, "app.js", "index.html", "notices.txt"]);

export function isPublished(path) {
  return path === "/" || (path?.startsWith("/") && published.has(path.slice(1)));
}
