import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

test("9110 §9.3.2: HEAD matches GET metadata for success and custom errors", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("é🌍"))
    .notFound((_, res) => res.html("<p>Missing</p>")));
  for (const path of ["/", "/missing"]) {
    const get = await exchange(message("GET " + path));
    const head = await exchange(message("HEAD " + path));
    const boundary = get.indexOf("\r\n\r\n") + 4;
    const normalize = wire => wire.replace(/^Date: .+$/m, "Date");
    assert.equal(normalize(head), normalize(get.slice(0, boundary)));
    assert.equal(Number(head.match(/Content-Length: (\d+)/)[1]), Buffer.byteLength(get.slice(boundary)));
  }
});

test("9110 §9.3.2: explicit HEAD overrides GET without leaking body bytes", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("get"))
    .head("/", (_, res) => res.setHeader("X-Handler", "head").text("six123")));
  const wire = await exchange(message("HEAD /"));
  assert.match(wire, /X-Handler: head\r\n/);
  assert.match(wire, /Content-Length: 6\r\nConnection: close\r\n\r\n$/);
});
