import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const packageUrl = new URL("../package.json", import.meta.url);
const manifest = JSON.parse(await readFile(packageUrl, "utf8"));
const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));

test("the package and website share Orbyte's MIT license", async () => {
  assert.equal(manifest.license, "MIT");
  assert.equal(lock.packages[""].license, manifest.license);
  const license = await readFile(new URL("../LICENSE", import.meta.url), "utf8");
  const site = new URL("../playground/public/", import.meta.url);
  assert.equal(await readFile(new URL("LICENSE.txt", site), "utf8"), license);
});

test("the separate React website uses reviewed MIT packages", async () => {
  const site = new URL("../playground/package-lock.json", import.meta.url);
  const { packages } = JSON.parse(await readFile(site, "utf8"));
  const reviewed = [
    ["node_modules/esbuild-wasm", "0.28.2", "MIT",
      "sha512-GccVwhv3mmOUVQHCQm2Ox/rby8n/EqUwvZxE6Pjfikrq/lWw9g9WX/u9EykWnpot3Ko6j426DgQdea2xWKIAQA=="],
    ["node_modules/react", "19.3.1", "MIT",
      "sha512-QNhWdt7nrgVWWQG58QuGsAR3jv3Hbe4mb4vz7w2csnHavciZJgda1CPNaldF6eVxv90ud3jUXpKlHL69gO38yw=="],
    ["node_modules/react-dom", "19.3.1", "MIT",
      "sha512-Y0bARz53lhEC1NMCASs0/j+faB/zqt3R8hpvg1e8+61ZVJ4UL0UdC4cBbXfZMcIuhrfgeILTLe+ZeBCavQPtKQ=="],
    ["node_modules/scheduler", "0.28.0", "MIT",
      "sha512-juorfCmIkIw8tT+p5BXSm6PJjQF/ycEYmKyzURCIt/RaZIhL+PulbQ9Yu2z1HdOJDdqDTlxA1+xKBmHXJsczAw=="],
  ];
  const dependencies = Object.entries(packages)
    .filter(([path]) => path !== "")
    .map(([path, entry]) => [path, entry.version, entry.license, entry.integrity]);
  assert.deepEqual(dependencies, reviewed, "Review website licenses and update notices");
});

test("the isolated TypeScript test tools retain reviewed licenses", async () => {
  const site = new URL("./types/package-lock.json", import.meta.url);
  const { packages } = JSON.parse(await readFile(site, "utf8"));
  const reviewed = [
    ["node_modules/@types/node", "22.18.12", "MIT",
      "sha512-BICHQ67iqxQGFSzfCFTT7MRQ5XcBjG5aeKh5Ok38UBbPe5fxTyE+aHFxwVrGyr8GNlqFMLKD1D3P2K/1ks8tog=="],
    ["node_modules/typescript", "5.9.3", "Apache-2.0",
      "sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw=="],
    ["node_modules/undici-types", "6.21.0", "MIT",
      "sha512-iwDZqg0QAGrg9Rav5H4n0M64c3mkR59cJ6wQp+7C4nI0gsmExaedaYLNO44eT4AtBBwjbTiGPMlt2Md0T9H9JQ=="],
  ];
  const dependencies = Object.entries(packages)
    .filter(([path]) => path !== "")
    .map(([path, entry]) => [path, entry.version, entry.license, entry.integrity]);
  assert.deepEqual(dependencies, reviewed, "Review TypeScript tool licenses and notices");
});

test("new and updated dependencies require a license and notice review", () => {
  // Record [lockfile path, version, license, integrity] after review in CONTRIBUTING.md.
  const reviewed = [];
  const dependencies = Object.entries(lock.packages)
    .filter(([path]) => path !== "")
    .map(([path, entry]) => [path, entry.version, entry.license, entry.integrity]);
  assert.deepEqual(dependencies, reviewed, "Review dependency licenses and required notices");
});

test("the project explicitly uses ES modules and runs on Node.js 22+", () => {
  assert.equal(manifest.type, "module");
  assert.equal(manifest.engines.node, ">=22");
  assert.ok(Number(process.versions.node.split(".")[0]) >= 22);
});

test("only the versioned Orbyte engine is publishable", async () => {
  assert.equal(manifest.name, "orbyte-server");
  assert.equal(manifest.private ?? false, false);
  assert.notEqual(manifest.version, "0.0.0");
  assert.equal(manifest.version, lock.packages[""].version);
  assert.equal(manifest.types, "./src/index.d.ts");
  assert.deepEqual(manifest.files, ["src/**/*.js", "src/index.d.ts"]);
  assert.equal(manifest.scripts.dev, "node playground/server.js");
  assert.ok(manifest.keywords.includes("http-server"));
  const site = new URL("../playground/package.json", import.meta.url);
  assert.equal(JSON.parse(await readFile(site, "utf8")).private, true);
});

test("internal transport and reply helpers stay outside the public API", async () => {
  const api = await import("orbyte-server");
  assert.deepEqual(Object.keys(api).sort(), ["Router", "cors", "createServer", "createStaticHandler", "json", "logger"]);
});

test("the engine has no external runtime dependencies", () => {
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    assert.deepEqual(Object.keys(manifest[field] ?? {}), [], field);
  }
});
