import assert from "node:assert/strict";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createStaticHandler } from "orbyte-server";
import { listen, message } from "./wire.js";

const date = "Wed, 21 Oct 2015 07:28:00 GMT";

async function fixture(t, options) {
  const root = await mkdtemp(join(tmpdir(), "orbyte-range-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "asset");
  await writeFile(path, "abcdef");
  await utimes(path, new Date(date), new Date(date));
  const serve = await createStaticHandler(root, options);
  const { exchange } = await listen(t, app => app.use(serve));
  return (value, range = "1-3", extra = "") => exchange(message("GET /asset",
    "Range: bytes=" + range + "\r\nIf-Range: " + value + "\r\n" + extra));
}

test("RFC 9110 §13.1.5 requires an exact strong date for If-Range", async t => {
  const get = await fixture(t, { strongLastModified: true });
  const partial = await get(date);
  assert.match(partial, /^HTTP\/1\.1 206 /);
  assert.match(partial, /Content-Range: bytes 1-3\/6\r\n/i);
  assert.ok(partial.endsWith("\r\n\r\nbcd"));
  assert.match(await get(date, "9-"), /^HTTP\/1\.1 416 /);
  assert.match(await get(date, "1-3", "If-None-Match: *\r\n"), /^HTTP\/1\.1 304 /);
  for (const value of ["Wed, 21 Oct 2015 07:27:59 GMT", "Wed, 21 Oct 2015 07:28:01 GMT",
    "invalid", date + "\r\nIf-Range: " + date]) {
    const full = await get(value, "9-");
    assert.match(full, /^HTTP\/1\.1 200 /);
    assert.ok(full.endsWith("\r\n\r\nabcdef"));
  }
});

test("file age alone cannot qualify a date and ETags still work in both modes", async t => {
  for (const options of [undefined, { strongLastModified: true }]) {
    const get = await fixture(t, options);
    const response = await get(date);
    if (!options) assert.match(response, /^HTTP\/1\.1 200 /);
    const tag = /ETag: ("[^"]+")/i.exec(response)[1];
    assert.match(await get(tag), /^HTTP\/1\.1 206 /);
    assert.match(await get("W/" + tag), /^HTTP\/1\.1 200 /);
  }
});
