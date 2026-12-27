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
  environment(t, "production");
  const response = handlerFailure(console, new Error("private data"));
  assert.equal(response.status, 500);
  assert.deepEqual(events, [["[Orbyte] Request handler failed", "HANDLER_FAILED"]]);
});

function environment(t, mode) {
  const before = process.env.NODE_ENV;
  t.after(() => {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  });
  process.env.NODE_ENV = mode;
}

test("custom 500 pages log the cause privately and retain CORS and Vary", async t => {
  environment(t, "development");
  const events = [];
  t.mock.method(console, "error", (...args) => events.push(args));
  t.mock.method(console, "info", () => {});
  const failure = new Error("development detail");
  const { exchange } = await listen(t, app => {
    app.get("/", (_, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*").setHeader("Vary", "Origin");
      res.setHeader("Set-Cookie", "stale");
      throw failure;
    });
    app.errorPage(500, (_, res) => res.text("failed"));
  }, { logger: console });
  const wire = await exchange(message("GET /"));
  assert.match(wire, /Access-Control-Allow-Origin: [*]/i);
  assert.match(wire, /Vary: Origin/i);
  assert.doesNotMatch(wire, /development detail|stale/);
  assert.equal(events.length, 1);
  assert.equal(events[0][1], failure);
  assert.match(events[0][1].stack, /error-boundary.test.js/);
});
