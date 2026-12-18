import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";
import { serializeResponse } from "../../src/http/serializer.js";

test("9110 §§6.6.1, 8.6: Date and length on final responses", async t => {
  const { exchange } = await listen(t, app => app.get("/:code", (req, res) =>
    res.status(Number(req.params.code)).empty()));
  for (const code of [200, 204, 205, 304, 404, 500, 599]) {
    const wire = await exchange(message("GET /" + code));
    assert.equal(Number(wire.split(" ")[1]), code);
    const dates = [...wire.matchAll(/\r\nDate: ([^\r]+)/g)];
    assert.equal(dates.length, 1);
    assert.equal(new Date(dates[0][1]).toUTCString(), dates[0][1]);
    assert.equal(wire.match(/Content-Length: 0\r\n/g)?.length ?? 0, [204, 304].includes(code) ? 0 : 1);
    assert.ok(wire.endsWith("\r\n\r\n"));
  }
});

test("9110 §§15.3.7, 15.5: required fields and unsupported upgrades", () => {
  for (const [status, key, value] of [
    [401, "WWW-Authenticate", 'Basic realm="local"'], [405, "Allow", ""],
    [407, "Proxy-Authenticate", "Basic"], [206, "Content-Range", "bytes 0-0/2"],
  ]) {
    const body = Buffer.from("a");
    assert.throws(() => serializeResponse({ status, body }), TypeError);
    const headers = { [key.toLowerCase()]: value };
    assert.ok(serializeResponse({ status, body, headers }).includes(key.toLowerCase() + ": " + value));
    if (value) assert.throws(() => serializeResponse({ status, headers: { [key]: " " } }), TypeError);
  }
  assert.throws(() => serializeResponse({ status: 426 }), RangeError);
  const headers = { "Content-Type": "multipart/byteranges; boundary=abc", "Content-Range": "bytes 0-0/2" };
  assert.throws(() => serializeResponse({ status: 206, headers }), TypeError);
});
