import { Router } from "orbyte-server";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listenHttp } from "../../src/http/http-server.js";
import { createStaticHandler } from "../../src/static/static-server.js";
import { mimeType } from "../../src/static/mime-types.js";
import { listen, message } from "../conformance/wire.js";

const example = fileURLToPath(new URL("../../examples/static-files/public/", import.meta.url));

async function serve(t, root, options) {
  const server = await listenHttp({
    port: 0,
    logger: { info() {}, error() {} },
    onRequest: await createStaticHandler(root, options),
  });
  t.after(() => server.close());
  return async (target, method = "GET", fieldsIn = "") => {
    const client = createConnection({ host: "127.0.0.1", port: server.address.port });
    client.setTimeout(4000, () => client.destroy(new Error("Static response timeout")));
    client.write(method + " " + target + " HTTP/1.1\r\nHost: localhost\r\n" + fieldsIn + "Connection: close\r\n\r\n");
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

test("immutable caching requires explicit approval of the current content", async t => {
  const root = await fixture(t);
  const path = join(root, "app.js");
  await writeFile(path, "abc");
  const digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  const options = { immutable: (url, hash) => url === "/app.js" && hash === digest };
  await assert.rejects(createStaticHandler(root, { immutable: true }), TypeError);
  const request = await serve(t, root, options);
  assert.equal((await request("/app.js")).headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  const failed = await request("/app.js", "GET", 'If-Match: "stale"\r\n');
  assert.equal(failed.status, 412);
  assert.equal(failed.headers.get("Cache-Control"), "no-cache");
  await writeFile(path, "xyz");
  const updated = await serve(t, root, options);
  assert.equal((await updated("/app.js")).headers.get("Cache-Control"), "no-cache");
});

test("static responses keep the validated file handle across pathname replacement", async t => {
  const root = await fixture(t);
  const path = join(root, "asset.txt");
  const original = "a".repeat(131073);
  await writeFile(path, original);
  const assets = await createStaticHandler(root);
  let replaced = false;
  const { exchange } = await listen(t, app => app.use(async (req, res) => {
    await assets(req, res);
    // The handler has prepared a file, but the HTTP writer has yet to read it.
    if (!replaced) {
      replaced = true;
      await rename(path, join(root, "..", "previous.txt"));
      await writeFile(path, "b".repeat(original.length));
    }
  }));
  const first = await exchange(message("GET /asset.txt"));
  assert.match(first, /^HTTP\/1\.1 200 /);
  assert.ok(first.slice(first.indexOf("\r\n\r\n") + 4) === original);
  const second = await exchange(message("GET /asset.txt"));
  assert.match(second, /^HTTP\/1\.1 404 [\s\S]*\r\n\r\n$/);
});

test("Unicode names resolve only to the inventoried spelling", async t => {
  const root = await fixture(t);
  const name = "café.txt";
  await writeFile(join(root, name), "public");
  const request = await serve(t, root);
  const found = await request("/" + encodeURIComponent(name));
  assert.equal(found.status, 200);
  assert.equal(found.body.toString(), "public");
  const alternate = await request("/" + encodeURIComponent(name.normalize("NFD")));
  assert.equal(alternate.status, 404);
  assert.equal(alternate.body.length, 0);
});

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

test("additional static media types are case insensitive", () => {
  for (const [ext, expected] of Object.entries({
    wasm: "application/wasm", woff: "font/woff", mp4: "video/mp4",
    pdf: "application/pdf", xml: "application/xml", webmanifest: "application/manifest+json",
  })) assert.equal(mimeType("file." + ext.toUpperCase()), expected);
});

test("timestamp drift admits unchanged bytes but rejects same-size edits", async t => {
  const root = await fixture(t);
  const path = join(root, "asset");
  await writeFile(path, "good");
  // Backdating can also change birthtime on macOS. Establish the baseline
  // before inventory, then advance time without changing file identity.
  await utimes(path, 1000000000, 1000000000);
  const request = await serve(t, root);
  await utimes(path, 1000000001, 1000000001);
  assert.equal((await request("/asset")).body.toString(), "good");
  await writeFile(path, "evil");
  assert.equal((await request("/asset")).status, 404);
});

test("static preconditions precede cache validation and range selection", async t => {
  const root = await fixture(t);
  await writeFile(join(root, "asset"), "abc");
  const request = await serve(t, root);
  const { headers } = await request("/asset");
  const tag = headers.get("ETag");
  const stale = "If-Unmodified-Since: Thu, 01 Jan 1970 00:00:00 GMT\r\n";
  for (const method of ["GET", "HEAD"]) {
    for (const field of [stale, 'If-Match: "old,*,tag"\r\n', "If-Match: W/" + tag + "\r\n"]) {
      const result = await request("/asset", method, field + "If-None-Match: *\r\nRange: bytes=0-1\r\n");
      assert.equal(result.status, 412);
      assert.equal(result.body.length, 0);
    }
    for (const match of ["*", '"other,tag", ' + tag]) {
      assert.equal((await request("/asset", method, "If-Match: " + match + "\r\n" + stale)).status, 200);
    }
    const date = headers.get("Last-Modified");
    for (const value of [date, "invalid"]) {
      assert.equal((await request("/asset", method, "If-Unmodified-Since: " + value + "\r\n")).status, 200);
    }
  }
});

test("cache validation honors ETag before dates on GET and HEAD", async t => {
  const request = await serve(t, example);
  const { headers } = await request("/");
  const tag = headers.get("ETag");
  const date = "If-Modified-Since: " + headers.get("Last-Modified") + "\r\n";
  assert.equal(headers.get("Cache-Control"), "no-cache");
  for (const method of ["GET", "HEAD"]) {
    for (const fields of [date, "If-None-Match: *\r\n", 'If-None-Match: "old", W/' + tag + "\r\n"]) {
      const result = await request("/", method, fields);
      assert.equal(result.status, 304);
      assert.equal(result.headers.get("ETag"), tag);
      assert.equal(result.body.length, 0);
    }
    assert.equal((await request("/", method, 'If-None-Match: "old"\r\n' + date)).status, 200);
  }
});

test("weak validators revalidate a cache but cannot authorize a partial transfer", async t => {
  const root = await fixture(t);
  await writeFile(join(root, "text"), "abcdef");
  const request = await serve(t, root);
  const { headers } = await request("/text");
  const weak = "W/" + headers.get("ETag");
  const range = "Range: bytes=2-4\r\n";
  const full = await request("/text", "GET", range + "If-Range: " + weak + "\r\n");
  assert.equal(full.status, 200);
  assert.equal(full.body.toString(), "abcdef");
  assert.equal(full.headers.has("Content-Range"), false);
  const cached = await request("/text", "GET", range + "If-None-Match: " + weak + "\r\n");
  assert.equal(cached.status, 304);
  assert.equal(cached.body.length, 0);
  for (const key of ["ETag", "Cache-Control", "Last-Modified"]) {
    assert.equal(cached.headers.get(key), headers.get(key));
  }
});

test("single byte ranges stream exact slices and respect validators", async t => {
  const root = await fixture(t);
  const data = Buffer.alloc(140000);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  await writeFile(join(root, "asset"), data);
  await writeFile(join(root, "empty"), "");
  const request = await serve(t, root);
  const tag = (await request("/asset", "HEAD")).headers.get("ETag");
  for (const [spec, start, end] of [
    ["0-0", 0, 0], ["1-131073", 1, 131073], ["-17", 139983, 139999],
    ["139990-", 139990, 139999], ["139999-999999", 139999, 139999],
  ]) {
    const result = await request("/asset", "GET", "Range: bytes=" + spec + "\r\nIf-Range: " + tag + "\r\n");
    assert.equal(result.status, 206);
    assert.equal(result.headers.get("Content-Range"), "bytes " + start + "-" + end + "/140000");
    assert.deepEqual(result.body, data.subarray(start, end + 1));
  }
  for (const spec of ["140000-", "-0"]) {
    const result = await request("/asset", "GET", "Range: bytes=" + spec + "\r\n");
    assert.equal(result.status, 416);
    assert.equal(result.headers.get("Content-Range"), "bytes */140000");
  }
  const range = "Range: bytes=0-1\r\n";
  assert.equal((await request("/empty", "GET", range)).status, 416);
  assert.equal((await request("/asset", "HEAD", range)).status, 200);
  for (const fields of [range + 'If-Range: "old"\r\n', "Range: bytes=1-2,4-5\r\n", "Range: bytes=3-1\r\n"]) {
    assert.deepEqual((await request("/asset", "GET", fields)).body, data);
  }
  assert.equal((await request("/asset", "GET", range + "If-None-Match: " + tag + "\r\n")).status, 304);
});

test("prefix mounts isolate files, preserve raw validation and support nested routers", async t => {
  const serve = await createStaticHandler(example);
  const { exchange } = await listen(t, app => {
    app.use("/assets/", serve);
    app.use("/org/:id", Router().use("/files", serve));
    app.get("/assets/health", (_, res) => res.text("ok"));
  });
  assert.match(await exchange(message("GET /assets/")), /^HTTP\/1.1 200 /);
  assert.match(await exchange(message("GET /assets/health")), /\r\n\r\nok$/);
  assert.match(await exchange(message("HEAD /assets/orbit.svg")), /^HTTP\/1.1 200 .*\r\n\r\n$/s);
  assert.match(await exchange(message("GET /org/7/files/orbit.svg", "Range: bytes=0-1\r\n")), /^HTTP\/1.1 206 /);
  assert.match(await exchange(message("POST /assets/a")), /^HTTP\/1.1 405 /);
  for (const path of ["/orbit.svg", "/assets2/orbit.svg", "/assets/%2e%2e/orbit.svg",
    "/assets/%2Forbit.svg", "/assets/%252e%252e/orbit.svg", "/assets//orbit.svg"]) {
    assert.match(await exchange(message("GET " + path)), /^HTTP\/1.1 404 /, path);
  }
});
