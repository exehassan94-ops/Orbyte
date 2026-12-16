import assert from "node:assert/strict";
import { test } from "node:test";
import { runMiddleware } from "../../src/middleware/middleware-engine.js";

test("middleware enters in order and unwinds in reverse", async () => {
  const events = [];
  const layer = (name) => async (_, res, next) => {
    events.push(name);
    await next();
    events.push("/" + name);
  };
  await runMiddleware([layer("a"), layer("b"), () => events.push("handler")], {}, {});
  assert.deepEqual(events, ["a", "b", "handler", "/b", "/a"]);
});

test("omitting next stops dispatch and calling it twice fails", async () => {
  await runMiddleware([() => {}, () => assert.fail()], {}, {});
  let calls = 0;
  await assert.rejects(runMiddleware([
    async (_, res, next) => { await next(); await next(); },
    () => calls++,
  ], {}, {}), /only be called once/);
  assert.equal(calls, 1);
});

test("unawaited next still completes before dispatch returns", async () => {
  const req = {};
  await runMiddleware([
    (_, res, next) => { next(); },
    async (request) => {
      await new Promise((resolve) => setImmediate(resolve));
      request.done = true;
    },
  ], req, {});
  assert.equal(req.done, true);
});

test("late next and next after a response are rejected", async () => {
  let late;
  await runMiddleware([(_, res, next) => { late = next; }], {}, {});
  assert.throws(late, /only be called once/);
  await assert.rejects(runMiddleware([(_, res, next) => next()], {}, { prepared: true }), /response/);
});
