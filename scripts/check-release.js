import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { project, release } from "../playground/pages.js";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const { name, version } = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
for (const entry of [lock, lock.packages[""]]) {
  assert.equal(entry.name, name);
  assert.equal(entry.version, version);
}
const tag = "v" + version;
assert.equal(read("CHANGELOG.md").match(/^## (\d+\.\d+\.\d+\S*)\s*$/m)?.[1], version);
const published = JSON.parse(read("playground/published.json"));
assert.ok(read("README.md").includes("Current release **" + release.tag + "**"), "README release");
assert.equal(release.tag, "v" + published.version);
assert.equal(release.notes, "https://github.com/exehassan94-ops/Orbyte/releases/tag/" + release.tag);
assert.equal(release.npm, "https://www.npmjs.com/package/" + name + "/v/" + published.version);

const record = process.argv.includes("--record-published");
if (record || process.argv.includes("--published")) {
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
  const repo = new URL(project.repository).pathname;
  const result = await fetch("https://api.github.com/repos" + repo + "/releases/tags/" + tag,
    { signal: AbortSignal.timeout(15000) });
  assert.equal(result.status, 200, "Expected a public GitHub release");
  const github = await result.json();
  assert.equal(github.tag_name, tag);
  assert.equal(github.draft, false);
  assert.equal(github.prerelease, false);
  if (record) {
    const file = new URL("../playground/published.json", import.meta.url);
    writeFileSync(file, JSON.stringify({ name, version }, null, 2) + "\n");
    console.log("Recorded", tag, "for the website. Keep the README release in sync.");
  } else {
    assert.equal(published.version, version, "Update the website with --record-published");
  }
}
console.log(name, tag, "release metadata consistent");
