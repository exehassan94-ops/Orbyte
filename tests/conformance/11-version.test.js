import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

test("9110 §6.2: use supported semantics for later HTTP/1.x minors", async t => {
  const { exchange } = await listen(t, app => app.get("/", (req, res) => res.text(req.version)));
  for (let minor = 0; minor <= 9; minor++) {
    const version = minor === 0 ? "1.0" : "1.1";
    const wire = await exchange(message("GET /").replace("HTTP/1.1", "HTTP/1." + minor));
    assert.ok(wire.startsWith("HTTP/" + version + " 200 "));
    assert.ok(wire.endsWith("\r\n\r\n" + version));
  }
  assert.match(await exchange("GET / HTTP/1.9\r\n\r\n"), /^HTTP\/1\.1 400 /);
});

test("9112 §2.3: distinguish malformed versions from unsupported major versions", async t => {
  const { exchange } = await listen(t, () => {});
  for (const version of ["HTTP/1", "HTTP/1.10", "http/1.1", "HTTP/1.x", "HTTP/2.0", "HTTP/9.9"]) {
    const wire = await exchange(message("GET /").replace("HTTP/1.1", version));
    assert.equal(wire.split(" ")[1], ["HTTP/2.0", "HTTP/9.9"].includes(version) ? "505" : "400");
    assert.match(wire, /Connection: close\r\n\r\n$/);
  }
});
