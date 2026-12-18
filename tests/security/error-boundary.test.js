import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "../conformance/wire.js";
import { handlerFailure } from "../../src/http/failure.js";

test("application error codes cannot select protocol statuses or expose details", async t => {
  const events = [];
  const logger = { info() {}, error(...args) { events.push(args); } };
  const error = Object.assign(new Error("private data"), { code: "BODY_TOO_LARGE" });
  const { exchange } = await listen(t, app => app.use(() => { throw error; }), { logger });
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 500 .*Content-Length: 0\r\nConnection: close\r\n\r\n$/s);
  assert.doesNotMatch(wire, /private data|BODY_TOO_LARGE/);
  assert.equal(events[0][1], error);
  assert.equal(events[0][2], "HANDLER_FAILED");
});

test("default diagnostics exclude the error payload", t => {
  const events = [];
  t.mock.method(console, "error", (...args) => events.push(args));
  const response = handlerFailure(console, new Error("private data"));
  assert.equal(response.status, 500);
  assert.deepEqual(events, [["[Orbyte] Request handler failed", "HANDLER_FAILED"]]);
});
