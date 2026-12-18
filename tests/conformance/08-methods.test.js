import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

test("9110 §§9.3.7, 10.2.1: server and resource OPTIONS, 405 and case sensitivity", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("ok"))
    .post("/items", (_, res) => res.empty()));
  for (const [line, status, allow] of [
    ["OPTIONS *", 204, "GET, POST, HEAD, OPTIONS"],
    ["OPTIONS /", 204, "GET, HEAD, OPTIONS"],
    ["GET /items", 405, "POST, OPTIONS"],
    ["OPTIONS /absent", 404], ["get /", 501], ["GET *", 400],
    ["CONNECT local:443", 501], ["CONNECT /", 400], ["CONNECT local", 400],
  ]) {
    const wire = await exchange(message(line));
    assert.equal(Number(wire.split(" ")[1]), status, line);
    assert.equal(wire.match(/\r\nAllow: ([^\r]+)/)?.[1], allow, line);
    if (status === 204) assert.doesNotMatch(wire, /Content-Length/i);
  }
});

test("9110 §9.3.7: custom OPTIONS can describe the resource", async t => {
  const { exchange } = await listen(t, app => app.options("/", (_, res) => res.text("details")));
  assert.match(await exchange(message("OPTIONS /")), /^HTTP\/1\.1 200 .*Content-Length: 7.*\r\n\r\ndetails$/s);
});
