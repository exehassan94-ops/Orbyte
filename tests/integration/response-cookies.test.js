import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createStaticHandler } from "orbyte-server";
import { listen, message } from "../conformance/wire.js";

function cookies(wire) {
  const head = wire.slice(0, wire.indexOf("\r\n\r\n"));
  return head.split("\r\n").filter(line => /^set-cookie:/i.test(line))
    .map(line => line.slice("Set-Cookie: ".length));
}

test("middleware and chained cookies preserve order, scope and JSON status", async t => {
  const { exchange } = await listen(t, app => {
    app.use((_, res, next) => {
      assert.equal(res.cookie("theme", "dark"), res);
      assert.equal(res.prepared, false);
      return next();
    });
    app.get("/", (_, res) => res.cookie("theme", "light", { path: "/app" })
      .cookie("refreshToken", "example", {
        httpOnly: true, secure: true, sameSite: "strict", maxAge: 7 * 24 * 60 * 60 * 1000,
      }).status(201).json({ ok: true }));
  });
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 201 .*\r\n\r\n\{"ok":true\}$/s);
  assert.deepEqual(cookies(wire), ["theme=dark; Path=/", "theme=light; Path=/app",
    "refreshToken=example; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Strict"]);
});

test("manual headers precede generated cookies without changing raw replacement rules", async t => {
  const manual = Object.freeze(["a=1; Expires=Thu, 01 Jan 1970 00:00:00 GMT", "b=2"]);
  const headers = Object.freeze({ "sEt-CoOkIe": manual });
  const { exchange } = await listen(t, app => {
    app.get("/set", (_, res) => res.setHeader("Set-Cookie", "old=1").cookie("x", "1")
      .setHeader("SET-COOKIE", "new=1").setHeader("X-Trace", "yes").cookie("y", "2").text("ok"));
    app.get("/array", (_, res) => res.cookie("x", "1").json({}, { headers }));
    app.get("/single", (_, res) => res.cookie("x", "1").empty({ headers: { "set-cookie": "a=1" } }));
  });
  const wire = await exchange(message("GET /set"));
  assert.match(wire, /\r\nX-Trace: yes\r\n/);
  assert.deepEqual(cookies(wire), ["new=1", "x=1; Path=/", "y=2; Path=/"]);
  assert.deepEqual(cookies(await exchange(message("GET /array"))), [...manual, "x=1; Path=/"]);
  assert.deepEqual(cookies(await exchange(message("GET /single"))), ["a=1", "x=1; Path=/"]);
});

test("invalid manual fields and collisions still throw and recovery emits cookies once", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.cookie("ok", "1");
    for (const value of [undefined, null, 1, ["x=1", "bad\r\nInjected: yes"]]) {
      assert.throws(() => res.empty({ headers: { "Set-Cookie": value } }), TypeError);
    }
    assert.throws(() => res.empty({ headers: { "Set-Cookie": "a=1", "set-cookie": "b=2" } }), /Duplicate/);
    res.setHeader("Set-Cookie", "manual=1");
    assert.throws(() => res.json({}, { headers: { "SET-cookie": ["other=1"] } }), /Duplicate/);
    assert.equal(res.prepared, false);
    res.text("recovered");
  }));
  const wire = await exchange(message("GET /"));
  assert.match(wire, /\r\n\r\nrecovered$/);
  assert.deepEqual(cookies(wire), ["manual=1", "ok=1; Path=/"]);
});

test("HEAD, redirect, empty, streams and mounted files use the shared cookie merge", async t => {
  const root = fileURLToPath(new URL("../../examples/static-files/public/", import.meta.url));
  const serve = await createStaticHandler(root);
  async function* chunks() { yield "abc"; }
  const { exchange } = await listen(t, app => {
    app.use((_, res, next) => { res.cookie("a", "1").cookie("b", "2"); return next(); });
    app.get("/text", (_, res) => res.text("abc"));
    app.get("/redirect", (_, res) => res.redirect("/text"));
    app.get("/empty", (_, res) => res.empty());
    app.get("/stream", (_, res) => res.stream(chunks()));
    app.get("/fixed", (_, res) => res.stream(chunks(), { length: 3 }));
    app.use("/files", serve);
  });
  for (const [line, status, pattern] of [
    ["HEAD /text", 200, /Content-Length: 3\r\n.*\r\n\r\n$/s],
    ["GET /redirect", 302, /\r\nLocation: \/text\r\n/],
    ["GET /empty", 204, /\r\n\r\n$/],
    ["GET /stream", 200, /\r\n\r\n3\r\nabc\r\n0\r\n\r\n$/],
    ["GET /fixed", 200, /\r\n\r\nabc$/],
    ["GET /files/", 200, /Content-Type: text\/html/i],
  ]) {
    const wire = await exchange(message(line));
    assert.ok(wire.startsWith("HTTP/1.1 " + status + " "), line);
    assert.match(wire, pattern);
    assert.deepEqual(cookies(wire), ["a=1; Path=/", "b=2; Path=/"]);
  }
});

test("cookie calls respect preparing, prepared, sealed and reentrant validation states", async t => {
  let retained;
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    retained = res;
    const late = () => res.cookie("late", "x");
    res.cookie("early", "ok");
    const options = new Proxy({}, { ownKeys() {
      res.json({ toJSON() { assert.throws(late, /no longer open/); return "done"; } });
      return [];
    } });
    assert.throws(() => res.cookie("nested", "x", options), /no longer open/);
    assert.throws(late, /no longer open/);
  }));
  const wire = await exchange(message("GET /"));
  assert.match(wire, /\r\n\r\n"done"$/);
  assert.deepEqual(cookies(wire), ["early=ok; Path=/"]);
  assert.throws(() => retained.cookie("late", "x"), /no longer open/);
});

test("custom error replies discard stale cookies and can issue fresh ones", async t => {
  const { exchange } = await listen(t, app => {
    app.get("/", (_, res) => res.cookie("stale", "1").setHeader("Set-Cookie", "old=2")
      .cookie("__Host-invalid", "sample"));
    app.onError((error, req, res) => {
      assert.ok(error instanceof TypeError);
      res.cookie("fresh", "1").status(422).empty();
    });
  });
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 422 /);
  assert.deepEqual(cookies(wire), ["fresh=1; Path=/"]);
  assert.doesNotMatch(wire, /stale|old=|sample/);
});

test("invalid calls leave the queue intact across injection and control cases", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.cookie("before", "ok");
    for (const bad of ["\r\nInjected: yes", "\0", "\t", "\x7f", "\x85", "\ud800"]) {
      for (const args of [["n" + bad, "x"], ["n", bad], ["n", "x", { path: "/" + bad }],
        ["n", "x", { domain: "x" + bad }]]) {
        assert.throws(() => res.cookie(...args), TypeError);
      }
    }
    assert.throws(() => res.cookie("a", "x", { maxAge: -1 }), RangeError);
    assert.throws(() => res.cookie("b", "x", { path: "/; Secure" }), TypeError);
    assert.throws(() => res.cookie("c", "x", { sameSite: "none" }), TypeError);
    res.cookie("after", "a;b=1").empty();
  }));
  const wire = await exchange(message("GET /"));
  assert.doesNotMatch(wire, /Injected/);
  assert.deepEqual(cookies(wire), ["before=ok; Path=/", "after=a%3Bb%3D1; Path=/"]);
});

test("inherited attributes never reach serialized fields", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    Object.defineProperty(Object.prototype, "domain", { configurable: true, value: "unwanted.example" });
    try {
      res.cookie("__Host-id", "ok", { secure: true });
    } finally {
      delete Object.prototype.domain;
    }
    res.empty();
  }));
  assert.deepEqual(cookies(await exchange(message("GET /"))), ["__Host-id=ok; Path=/; Secure"]);
});

test("concurrent pipelines isolate cookie queues across sockets and keep-alive requests", async t => {
  const { exchange } = await listen(t, app => {
    app.get("/:id", async (req, res) => {
      if (req.params.id !== "skip") res.cookie("first", req.params.id);
      await setImmediate();
      if (req.params.id !== "skip") res.cookie("second", req.params.id);
      res.empty();
    });
  });
  await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    const ids = ["a" + i, "skip", "b" + i];
    const wire = await exchange(ids.map((id, j) => j === 2 ? message("GET /" + id)
      : "GET /" + id + " HTTP/1.1\r\nHost: local\r\n\r\n").join(""));
    const replies = wire.split("\r\n\r\n");
    assert.equal(replies.pop(), "");
    assert.equal(replies.length, 3);
    for (const [j, header] of replies.entries()) {
      assert.match(header, /^HTTP\/1.1 204 /);
      assert.deepEqual(cookies(header + "\r\n\r\n"), j === 1 ? [] :
        ["first=" + ids[j] + "; Path=/", "second=" + ids[j] + "; Path=/"]);
    }
  }));
});
