import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listenHttp } from "../../src/http/http-server.js";
import { createStaticHandler } from "../../src/static/static-server.js";
import { mimeType } from "../../src/static/mime-types.js";

const example = fileURLToPath(new URL("../../examples/static-files/public/", import.meta.url));

async function serve(t, root, options) {
  const server = await listenHttp({
    port: 0,
    logger: { info() {}, error() {} },
    onRequest: await createStaticHandler(root, options),
  });
  t.after(() => server.close());
  return async (target, method = "GET") => {
    const client = createConnection({ host: "127.0.0.1", port: server.address.port });
    client.setTimeout(4000, () => client.destroy(new Error("Static response timeout")));
    client.write(method + " " + target + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    const wire = await buffer(client);
    const split = wire.indexOf("\r\n\r\n");
    assert.ok(split > 0);
    const [status, ...fields] = wire.toString("ascii", 0, split).split("\r\n");
    return {
      status: Number(status.split(" ")[1]),
      headers: new Map(fields.map((line) => line.split(": "))),
      body: wire.subarray(split + 4),
    };
  };
}

async function fixture(t) {
  const parent = await mkdtemp(join(tmpdir(), "orbyte-static-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "public");
  await mkdir(root);
  return root;
}

test("example assets reach TCP clients byte-for-byte with correct MIME types", async (t) => {
  const request = await serve(t, example);
  for (const [file, type] of [
    ["index.html", "text/html; charset=utf-8"], ["styles.css", "text/css; charset=utf-8"],
    ["script.js", "text/javascript; charset=utf-8"], ["orbit.svg", "image/svg+xml"],
  ]) {
    const response = await request(file === "index.html" ? "/" : "/" + file + "?v=1");
    const bytes = await readFile(join(example, file));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), type);
    assert.equal(response.headers.get("Content-Length"), String(bytes.length));
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.deepEqual(response.body, bytes);
  }
});

test("concurrent GET and HEAD requests keep asset metadata and bodies separate", async (t) => {
  const request = await serve(t, example);
  const files = ["index.html", "styles.css", "script.js", "orbit.svg"];
  const assets = await Promise.all(files.map((file) => readFile(join(example, file))));
  await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    const index = i % files.length;
    const method = i % 8 < 4 ? "GET" : "HEAD";
    const response = await request("/" + files[index] + "?v=" + i, method);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), mimeType(files[index]));
    assert.equal(response.headers.get("Content-Length"), String(assets[index].length));
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.deepEqual(response.body, method === "GET" ? assets[index] : Buffer.alloc(0));
  }));
});

test("HEAD sends GET metadata without bytes and POST returns 405", async (t) => {
  const request = await serve(t, example);
  const head = await request("/", "HEAD");
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), String((await request("/")).body.length));
  assert.equal(head.body.length, 0);
  const post = await request("/", "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("Allow"), "GET, HEAD");
});

test("nested indexes, encoded names, binary data and exact file limits", async (t) => {
  const root = await fixture(t);
  const bytes = Buffer.of(0, 255, 13, 10);
  await mkdir(join(root, "docs"));
  await writeFile(join(root, "docs", "index.html"), "test");
  await writeFile(join(root, "a b.PNG"), bytes);
  await writeFile(join(root, "large"), "12345");
  await writeFile(join(root, "empty"), "");
  const request = await serve(t, root, { maxFileBytes: 4 });
  assert.equal((await request("/docs/")).body.toString(), "test");
  const png = await request("/a%20b.PNG");
  assert.equal(png.headers.get("Content-Type"), "image/png");
  assert.deepEqual(png.body, bytes);
  assert.equal((await request("/large")).status, 404);
  const empty = await request("/empty");
  assert.equal(empty.status, 200);
  assert.equal(empty.headers.get("Content-Type"), "application/octet-stream");
  await assert.rejects(createStaticHandler(root, { maxFileBytes: -1 }), RangeError);
});

test("no listings, hidden files, traversal or linked indexes", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "sub"));
  await writeFile(join(root, ".env"), "hidden");
  const outside = join(root, "..", "outside");
  await mkdir(outside);
  await writeFile(join(outside, "index.html"), "private");
  await symlink(outside, join(root, "link"), process.platform === "win32" ? "junction" : "dir");
  const request = await serve(t, root);
  for (const path of ["/", "/sub", "/sub/", "/missing", "/.env", "/link/",
    "/../outside/index.html", "/%2E%2E/outside/index.html", "/%2foutside"]) {
    for (const method of ["GET", "HEAD"]) {
      const result = await request(path, method);
      assert.equal(result.status, 404, path);
      assert.equal(result.headers.get("Content-Length"), "0");
      assert.equal(result.headers.has("Content-Type"), false);
      assert.equal(result.body.length, 0);
    }
  }
  assert.equal((await request("/%ff")).status, 400);
});

test("extension lookup is case insensitive and uses a binary fallback", () => {
  assert.equal(mimeType("photo.JPEG"), "image/jpeg");
  assert.equal(mimeType("file.json"), "application/json");
  assert.equal(mimeType("favicon.ico"), "image/x-icon");
  assert.equal(mimeType("file.html.unknown"), "application/octet-stream");
});
