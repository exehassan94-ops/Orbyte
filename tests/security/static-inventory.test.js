import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createAssetCheck, openAsset } from "../../src/security/path-validator.js";

test("inventory uses lstat when directory entries misclassify regular files", async t => {
  const root = await fs.mkdtemp(join(tmpdir(), "orbyte-inventory-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(join(root, "nested"));
  await fs.writeFile(join(root, "nested", "asset.txt"), "public");
  const opendir = fs.opendir;
  const mock = t.mock.method(fs, "opendir", async function* (path) {
    for await (const entry of await opendir(path)) {
      yield { name: entry.name, isSymbolicLink: () => true };
    }
  });
  syncBuiltinESMExports();
  t.after(() => { mock.mock.restore(); syncBuiltinESMExports(); });
  const check = await createAssetCheck(root, 1024);
  const path = join(root, "nested", "asset.txt");
  const file = await openAsset(path);
  try {
    assert.ok(await check(path, await file.stat({ bigint: true }), file));
  } finally {
    await file.close();
  }
});

test("inventory excludes actual directory links and multiply linked files", async t => {
  const parent = await fs.mkdtemp(join(tmpdir(), "orbyte-inventory-links-"));
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = join(parent, "public");
  const outside = join(parent, "private");
  await fs.mkdir(root);
  await fs.mkdir(outside);
  await fs.writeFile(join(outside, "secret.txt"), "private");
  await fs.symlink(outside, join(root, "escape"), process.platform === "win32" ? "junction" : "dir");
  await fs.link(join(outside, "secret.txt"), join(root, "alias.txt"));
  const check = await createAssetCheck(root, 1024);
  for (const path of [join(root, "escape", "secret.txt"), join(root, "alias.txt")]) {
    const file = await openAsset(path);
    try {
      assert.equal(await check(path, await file.stat({ bigint: true }), file), null);
    } finally {
      await file.close();
    }
  }
});
