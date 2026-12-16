import { build } from "esbuild-wasm";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const output = new URL("dist/", root);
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
  define: { "process.env.NODE_ENV": '"production"' },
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

for (const file of ["styles.css", "assets/brand/mark.svg", "assets/server.svg", "assets/cursor.svg", "LICENSE.txt"]) {
  await emit(file, await readFile(new URL("public/" + file, root)));
}

const notices = [];
for (const name of ["react", "react-dom", "scheduler"]) {
  const license = await readFile(new URL("node_modules/" + name + "/LICENSE", root), "utf8");
  notices.push(name + "\n\n" + license);
}
await emit("notices.txt", notices.join("\n"));
await emit("index.html", template.replace("<!--app-->", () => render()));
