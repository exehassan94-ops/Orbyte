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
  const html = await readFile(new URL("index.html", site), "utf8");
  assert.match(html, /<footer\b[^>]*>[\s\S]*href="LICENSE\.txt">MIT License<\/a>[\s\S]*<\/footer>/);
  assert.equal(await readFile(new URL("LICENSE.txt", site), "utf8"), license);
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

test("the package remains private during development", () => {
  assert.equal(manifest.private, true);
});

test("the engine has no external runtime dependencies", () => {
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    assert.deepEqual(Object.keys(manifest[field] ?? {}), [], field);
  }
});
