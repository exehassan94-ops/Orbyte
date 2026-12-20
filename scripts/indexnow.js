import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { origin } from "../playground/assets.js";
import { pages } from "../playground/pages.js";

export async function notify(key, previous, request = fetch) {
  if (!/^[a-f0-9]{32}$/.test(key)) throw new Error("Invalid IndexNow key format");
  const options = () => ({ redirect: "error", signal: AbortSignal.timeout(15000) });
  async function read(url) {
    const response = await request(url, options());
    if (response.status !== 200) throw new Error("Live site returned " + response.status);
    return response.text();
  }
  if (await read(origin + "/" + key + ".txt") !== key) throw new Error("Ownership check failed");
  const sitemap = await read(origin + "/sitemap.xml");
  const current = {};
  const changed = [];
  for (const { path } of pages) {
    const url = origin + path;
    if (!sitemap.includes("<loc>" + url + "</loc>")) throw new Error("Missing from live sitemap: " + path);
    const html = await read(url);
    if (!html.includes('rel="canonical" href="' + url + '"') || /noindex/i.test(html)) {
      throw new Error("Check canonical or indexing policy for " + path);
    }
    current[url] = createHash("sha256").update(html).digest("hex");
    if (previous[url] !== current[url]) changed.push(url);
  }
  if (changed.length) {
    const result = await request("https://api.indexnow.org/indexnow", {
      ...options(), method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host: new URL(origin).hostname, key, urlList: changed }),
    });
    if (![200, 202].includes(result.status)) throw new Error("IndexNow returned " + result.status);
    console.log("IndexNow HTTP status:", result.status);
  }
  console.log("URLs submitted:", changed.length);
  return current;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = ".indexnow-state.json";
  const data = await readFile(file, "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return "{}";
  });
  const next = await notify(process.env.INDEXNOW_KEY, JSON.parse(data));
  await writeFile(file, JSON.stringify(next));
}
