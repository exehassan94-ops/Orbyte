import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const packageUrl = new URL("../package.json", import.meta.url);
const manifest = JSON.parse(await readFile(packageUrl, "utf8"));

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
