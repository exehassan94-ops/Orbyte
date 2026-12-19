import { build, transform } from "esbuild-wasm";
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
const template = await readFile(new URL("index.html", root), "utf8");
await mkdir(new URL("assets/brand/", output), { recursive: true });
const client = await build({
  ...options, entryPoints: ["src/client.jsx"], outfile: "dist/app.js",
  write: false, minify: true, legalComments: "inline",
});
await emit("app.js", client.outputFiles[0].contents);

for (const file of copiedAssets) {
  const source = await readFile(new URL("public/" + file, root));
  if (file.endsWith(".css")) {
    const { code } = await transform(source, { loader: "css", minify: true });
    await emit(file, code);
  } else {
    await emit(file, source);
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
  const html = template.replace("<!--metadata-->", () => metadata(page, homepage))
    .replace("<!--app-->", () => render(page, breadcrumbs(page)));
  await emit(folder + "index.html", html);
}
await emit("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + new URL("sitemap.xml", homepage).href + "\n");
await emit("sitemap.xml", sitemap(homepage));
