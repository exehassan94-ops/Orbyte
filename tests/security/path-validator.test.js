import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RequestParser } from "../../src/http/parser/request-parser.js";
import { createPathResolver, StaticPathError } from "../../src/security/path-validator.js";

async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), "orbyte-path-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "public");
  const sibling = join(parent, "public-other");
  await mkdir(root);
  await mkdir(sibling);
  await writeFile(join(sibling, "private.txt"), "outside");
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "assets", "café + 50%.txt"), "inside");
  await writeFile(join(root, ".env"), "hidden");
  return { root, sibling, resolvePath: await createPathResolver(root) };
}

test("resolves a parsed request path without using its query", async (t) => {
  const { root, resolvePath } = await fixture(t);
  const input = "GET /assets/caf%C3%A9%20+%2050%25.txt?x=1 HTTP/1.1\r\nHost: local\r\n\r\n";
  const { request } = new RequestParser().push(Buffer.from(input));
  assert.deepEqual(await resolvePath(request.path), {
    path: await realpath(join(root, "assets", "café + 50%.txt")), kind: "file",
  });
});

test("identifies directories without listing them or picking an index", async (t) => {
  const { root, resolvePath } = await fixture(t);
  assert.deepEqual(await resolvePath("/"), { path: await realpath(root), kind: "directory" });
  for (const path of ["/assets", "/assets/"]) {
    assert.deepEqual(await resolvePath(path), {
      path: await realpath(join(root, "assets")), kind: "directory",
    });
  }
});

test("blocks dot segments, hidden files, ambiguous encoding and Windows special paths", async (t) => {
  const { resolvePath } = await fixture(t);
  for (const path of [
    "/../public-other/private.txt", "/%2e%2E/public-other/private.txt", "/./assets",
    "/%252e%252e/private.txt", "/.env", "/%2Eenv", "/assets/.git/config",
    "//server/share", "/assets//file", "/a%2fb", "/a%5Cb", "/a\\b", "/%00",
    "/C:/Windows", "/file%3Astream", "/NUL.txt", "/COM1", "/LPT%C2%B2.txt",
    "/aux%20.txt", "/assets.", "/assets%20",
  ]) {
    await assert.rejects(resolvePath(path), { code: "PATH_FORBIDDEN" }, path);
  }
});

test("rejects malformed input and excessive nesting before filesystem lookup", async (t) => {
  const { resolvePath } = await fixture(t);
  for (const path of [null, "", "relative", "*", "/a?b", "/a#b", "/%", "/%C0%AF"]) {
    await assert.rejects(resolvePath(path), { code: "INVALID_PATH" });
  }
  await assert.rejects(resolvePath("/a".repeat(65)), { code: "PATH_TOO_DEEP" });
});

test("missing paths and file-as-directory errors omit local details", async (t) => {
  const { resolvePath } = await fixture(t);
  for (const path of ["/missing", "/assets/café + 50%25.txt/", "/assets/café + 50%25.txt/x"]) {
    await assert.rejects(resolvePath(path),
      (error) => error instanceof StaticPathError && error.message === "NOT_FOUND");
  }
});

test("rejects both internal and escaping directory links, including junctions", async (t) => {
  const { root, sibling, resolvePath } = await fixture(t);
  const type = process.platform === "win32" ? "junction" : "dir";
  await symlink(sibling, join(root, "outside"), type);
  await symlink(join(root, "assets"), join(root, "inside"), type);
  await assert.rejects(resolvePath("/outside/private.txt"), { code: "PATH_FORBIDDEN" });
  await assert.rejects(resolvePath("/inside"), { code: "PATH_FORBIDDEN" });
});

test("rejects multiply linked files", async (t) => {
  const { root, sibling, resolvePath } = await fixture(t);
  await link(join(sibling, "private.txt"), join(root, "alias.txt"));
  await assert.rejects(resolvePath("/alias.txt"), { code: "PATH_FORBIDDEN" });
});

test("static root must be an existing directory", async (t) => {
  const { root } = await fixture(t);
  await assert.rejects(createPathResolver(""), TypeError);
  await assert.rejects(createPathResolver(join(root, ".env")), TypeError);
  await assert.rejects(createPathResolver(join(root, "absent")), { code: "ENOENT" });
});
