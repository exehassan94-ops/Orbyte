import { build, transform } from "esbuild-wasm";
import { createHash } from "node:crypto";
import { copiedAssets, origin } from "./assets.js";
import { breadcrumbs, pages, project, release } from "./pages.js";
import { metadata, sitemap } from "./seo.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const output = new URL("dist/", root);
const homepage = origin + "/";
// Keep unchanged file identities stable for previews already running on Orbyte.
async function emit(file, contents) {
  const destination = new URL(file, output);
  try {
    if ((await readFile(destination)).equals(Buffer.from(contents))) return;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await writeFile(destination, contents);
}

const options = {
  absWorkingDir: fileURLToPath(root),
  bundle: true,
  format: "esm",
  jsx: "automatic",
  // Both React bundles receive only public metadata for the selected version.
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.ORBYTE_PROJECT": JSON.stringify(project),
    "process.env.ORBYTE_RELEASE": JSON.stringify(release),
  },
};

// Render the initial page once so readers can see it before the browser loads React.
process.env.NODE_ENV = "production";
await build({
  ...options, entryPoints: ["src/render.jsx"], platform: "node",
  packages: "external", outfile: ".build/render.mjs",
});
const { render } = await import("./.build/render.mjs");
await mkdir(new URL("bundles/", output), { recursive: true });
async function bundle(name, extension, bytes) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  const path = "bundles/" + name + "-" + hash + "." + extension;
  await emit(path, bytes);
  return "/" + path;
}
const css = await readFile(new URL("public/styles.css", root));
const { code } = await transform(css, { loader: "css", minify: true });
const stylesheet = await bundle("styles", "css", code);
const template = (await readFile(new URL("index.html", root), "utf8"))
  .replace("/styles.css", stylesheet);
await mkdir(new URL("assets/brand/", output), { recursive: true });
const client = await build({
  ...options, entryPoints: ["src/client.jsx"], outfile: "dist/app.js",
  write: false, minify: true, legalComments: "inline",
});
const script = await bundle("app", "js", client.outputFiles[0].contents);
const missing = await build({
  ...options, entryPoints: ["src/missing.js"], write: false, minify: true,
});
const robot = await bundle("missing", "js", missing.outputFiles[0].contents);

for (const file of copiedAssets) {
  const source = await readFile(new URL("public/" + file, root));
  await emit(file, source);
  if (file === "assets/brand/orbyte-favicon.png") {
    // A single ICO directory entry can embed the original PNG losslessly.
    const width = source.readUInt32BE(16);
    const height = source.readUInt32BE(20);
    if (width !== 96 || height !== 96) throw new Error("Expected a 96px favicon");
    const header = Buffer.alloc(22);
    header.writeUInt16LE(1, 2); // Icon
    header.writeUInt16LE(1, 4); // One image
    header[6] = width;
    header[7] = height;
    header.writeUInt16LE(1, 10); // Color planes
    header.writeUInt16LE(32, 12);
    header.writeUInt32LE(source.length, 14);
    header.writeUInt32LE(header.length, 18);
    await emit("favicon.ico", Buffer.concat([header, source]));
  }
}

const notices = [];
for (const name of ["react", "react-dom", "scheduler"]) {
  const license = await readFile(new URL("node_modules/" + name + "/LICENSE", root), "utf8");
  notices.push(name + "\n\n" + license);
}
await emit("notices.txt", notices.join("\n"));
for (const page of pages) {
  const folder = page.path.slice(1);
  await mkdir(new URL(folder, output), { recursive: true });
  const html = template.replace("<!--metadata-->", () => metadata(page, homepage, script))
    .replace("<!--app-->", () => render(page, breadcrumbs(page)));
  await emit(folder + "index.html", html);
}
await emit("404.html", template
  .replace("<!--metadata-->", '<title>Page not found | Orbyte</title><meta name="robots" content="noindex">' +
    '<script type="module" src="' + robot + '"></script>')
  .replace("<!--app-->", await readFile(new URL("404.html", root), "utf8")));
await emit("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + new URL("sitemap.xml", homepage).href + "\n");
await emit("sitemap.xml", sitemap(homepage));
const indexKey = process.env.INDEXNOW_KEY;
if (indexKey) {
  if (!/^[a-f0-9]{32}$/.test(indexKey)) throw new Error("Invalid IndexNow key format");
  await emit(indexKey + ".txt", indexKey);
}
