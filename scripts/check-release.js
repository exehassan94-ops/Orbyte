import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { release } from "../playground/pages.js";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { name, version } = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
for (const entry of [lock, lock.packages[""]]) {
  assert.equal(entry.name, name);
  assert.equal(entry.version, version);
}
const tag = "v" + version;
assert.equal(read("CHANGELOG.md").match(/^## (\d+\.\d+\.\d+\S*)\s*$/m)?.[1], version);
assert.ok(read("README.md").includes("Current release **" + tag + "**"), "README release");
assert.equal(release.tag, tag);
assert.equal(release.notes, "https://github.com/exehassan94-ops/Orbyte/releases/tag/" + tag);
assert.equal(release.npm, "https://www.npmjs.com/package/" + name + "/v/" + version);

if (process.argv.includes("--published")) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const ref = "refs/tags/" + tag;
  const local = git("rev-parse", "--verify", ref);
  assert.equal(git("ls-remote", "--exit-code", "origin", ref).split(/\s/)[0], local);
  assert.equal(JSON.parse(git("show", ref + ":package.json")).version, version);
  const response = await fetch("https://registry.npmjs.org/" + encodeURIComponent(name) + "/latest",
    { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const latest = await response.json();
  assert.equal(latest.name, name);
  assert.equal(latest.version, version);
}
console.log(name, tag, "release metadata consistent");
