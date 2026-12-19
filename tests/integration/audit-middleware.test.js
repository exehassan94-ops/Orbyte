import assert from "node:assert/strict";
import { test } from "node:test";
import { cors } from "orbyte-server";
import { listen, message } from "../conformance/wire.js";

test("error chains can forward async failures and safely lose a failed 500 page", async t => {
  const seen = [];
  const { exchange } = await listen(t, app => {
    app.get("/", () => { throw new Error("private route"); });
    app.onError(async error => {
      seen.push(error.message);
      throw new Error("private middleware");
    });
    app.onError((error, req, res, next) => {
      seen.push(error.message);
      return next(error);
    });
    app.errorPage(500, async () => {
      seen.push("fallback");
      throw new Error("private page");
    });
  });
  const wire = await exchange(message("GET /"));
  assert.deepEqual(seen, ["private route", "private middleware", "fallback"]);
  assert.match(wire, /^HTTP\/1\.1 500 /);
  assert.doesNotMatch(wire, /private|[\r\n]HTTP\//);
});

test("a pending observer cannot delay a response or the next connection", async t => {
  const gate = Promise.withResolvers();
  const seen = [];
  const { exchange } = await listen(t, app => app.get("/", (_, res) => res.text("ok")), {
    onEvent(event) {
      if (event.type !== "request") return;
      seen.push(event);
      return gate.promise;
    },
  });
  try {
    for (let i = 0; i < 2; i++) assert.match(await exchange(message("GET /")), /\r\n\r\nok$/);
    assert.equal(seen.length, 2);
  } finally {
    gate.resolve();
  }
});

test("an error handler cannot prepare a response after the deadline", async t => {
  const gate = Promise.withResolvers();
  const finished = Promise.withResolvers();
  let signal;
  const { exchange } = await listen(t, app => {
    app.get("/", () => { throw new Error("route"); });
    app.onError(async (_, req, res) => {
      signal = req.signal;
      await gate.promise;
      try {
        res.text("late");
        finished.resolve(null);
      } catch (error) {
        finished.resolve(error);
      }
    });
  }, { handlerTimeoutMs: 100 });
  const wire = await exchange(message("GET /"));
  gate.resolve();
  assert.match(wire, /^HTTP\/1\.1 503 /);
  assert.ok(signal.aborted);
  assert.equal(await finished.promise, signal.reason);
});

test("CORS and application Vary fields survive case-insensitive header merging", async t => {
  const { exchange } = await listen(t, app => {
    app.use((_, res, next) => {
      res.setHeader("vary", "Accept");
      return next();
    });
    app.use(cors({ origins: ["https://example.org"] }));
    app.get("/", (_, res) => res.text("ok", { headers: { VARY: "Accept-Language" } }));
  });
  const origin = "Origin: https://example.org\r\n";
  const get = await exchange(message("GET /", origin));
  assert.match(get, /^HTTP\/1\.1 200 /);
  assert.match(get, /^vary: Accept-Language, Accept, Origin\r?$/im);
  const options = await exchange(message("OPTIONS /", origin + "Access-Control-Request-Method: GET\r\n"));
  assert.match(options, /^HTTP\/1\.1 204 /);
  assert.match(options, /^vary: Accept, Origin, Access-Control-Request-Method, Access-Control-Request-Headers\r?$/im);
});
