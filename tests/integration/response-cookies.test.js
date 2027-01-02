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

const expired = "Expires=Thu, 01 Jan 1970 00:00:00 GMT";

test("clearCookie expires the default host-only scope and preserves the selected status", async t => {
  const { exchange } = await listen(t, app => app.post("/", (req, res) => {
    res.status(202);
    assert.equal(res.clearCookie("id"), res);
    assert.equal(res.prepared, false);
    assert.equal(req.getCookie("id"), "original");
    res.json({ ok: true });
  }));
  const wire = await exchange(message("POST /", "Cookie: id=original\r\n"));
  assert.match(wire, /^HTTP\/1.1 202 .*\r\n\r\n\{"ok":true\}$/s);
  assert.deepEqual(cookies(wire), ["id=; Max-Age=0; Path=/; " + expired]);
});

test("clearCookie preserves scope and flags while overriding both lifetimes without mutation", async t => {
  const options = Object.freeze({ domain: ".EXAMPLE.com", path: "/accounts", secure: true,
    httpOnly: true, sameSite: "strict", maxAge: 604800000, expires: new Date("2030-01-02T03:04:05Z") });
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.clearCookie("id", options).cookie("id", "new", options).redirect("/done");
  }));
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 302 /);
  assert.deepEqual(cookies(wire), [
    "id=; Max-Age=0; Domain=example.com; Path=/accounts; " + expired + "; HttpOnly; Secure; SameSite=Strict",
    "id=new; Max-Age=604800; Domain=example.com; Path=/accounts; Expires=Wed, 02 Jan 2030 03:04:05 GMT; HttpOnly; Secure; SameSite=Strict",
  ]);
  assert.equal(options.expires.toISOString(), "2030-01-02T03:04:05.000Z");
});

test("repeated and scoped removals stay independent across middleware, streams and keep-alive", async t => {
  const { exchange } = await listen(t, app => {
    app.use((req, res, next) => {
      if (req.path === "/remove") res.clearCookie("id", { path: "/admin" });
      return next();
    });
    app.get("/remove", (_, res) => res.clearCookie("id", { path: "/admin" })
      .clearCookie("id").clearCookie("other").stream((async function* () { yield "ok"; })(),
        { length: 2, headers: { "Set-Cookie": ["manual=1"] } }));
    app.get("/next", (_, res) => res.empty());
  });
  const wire = await exchange("GET /remove HTTP/1.1\r\nHost: local\r\n\r\n" + message("GET /next"));
  assert.match(wire, /^HTTP\/1.1 200 .*\r\n\r\nokHTTP\/1.1 204 /s);
  const admin = "id=; Max-Age=0; Path=/admin; " + expired;
  assert.deepEqual(cookies(wire), ["manual=1", admin, admin,
    "id=; Max-Age=0; Path=/; " + expired, "other=; Max-Age=0; Path=/; " + expired]);
  assert.deepEqual(cookies(wire.slice(wire.indexOf("HTTP/1.1 204"))), []);
});

test("clearCookie enforces mixed-case security prefixes and SameSite before queuing", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    for (const name of ["__Host-id", "__hOsT-id", "__Secure-id", "__sEcUrE-id"]) {
      assert.throws(() => res.clearCookie(name), TypeError);
      assert.throws(() => res.clearCookie(name, { secure: false }), TypeError);
    }
    for (const name of ["__Host-id", "__HOST-id"]) {
      for (const scope of [{ domain: "example.com" }, { path: "/account" }]) {
        assert.throws(() => res.clearCookie(name, { secure: true, ...scope }), TypeError);
      }
    }
    assert.throws(() => res.clearCookie("x", { sameSite: "none" }), TypeError);
    res.clearCookie("__Host-id", { secure: true, sameSite: "none" })
      .clearCookie("__Secure-id", { secure: true, path: "/app", domain: "example.com" }).empty();
  }));
  assert.deepEqual(cookies(await exchange(message("GET /"))), [
    "__Host-id=; Max-Age=0; Path=/; " + expired + "; Secure; SameSite=None",
    "__Secure-id=; Max-Age=0; Domain=example.com; Path=/app; " + expired + "; Secure",
  ]);
});

test("clearCookie ignores conflicting lifetime data but rejects accessors and scope injection", async t => {
  let reads = 0;
  const hostile = { toString() { throw new Error("unexpected coercion"); } };
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.cookie("before", "ok");
    for (const key of ["expires", "maxAge", "secure", "domain", "path"]) {
      assert.throws(() => res.clearCookie("id", { get [key]() { reads++; return 1; } }), TypeError);
    }
    for (const bad of ["\r\nInjected: yes", "; Secure", "\0", "\x7f", "\x85", "\ud800"]) {
      assert.throws(() => res.clearCookie("n" + bad), TypeError);
      assert.throws(() => res.clearCookie("n", { path: "/" + bad }), TypeError);
      assert.throws(() => res.clearCookie("n", { domain: "example.com" + bad }), TypeError);
    }
    for (const invalid of [null, [], { unknown: true }, Object.create({ secure: true })]) {
      assert.throws(() => res.clearCookie("id", invalid), TypeError);
    }
    res.clearCookie("a", { maxAge: Infinity, expires: new Date(NaN) })
      .clearCookie("b", { maxAge: hostile, expires: hostile }).empty();
  }));
  const wire = await exchange(message("GET /"));
  assert.equal(reads, 0);
  assert.doesNotMatch(wire, /Injected/);
  assert.deepEqual(cookies(wire), ["before=ok; Path=/", "a=; Max-Age=0; Path=/; " + expired,
    "b=; Max-Age=0; Path=/; " + expired]);
});

test("clearCookie obeys response guards and discards pending removals on error", async t => {
  let retained;
  const { exchange } = await listen(t, app => {
    app.get("/", (_, res) => {
      res.clearCookie("stale");
      throw new Error("stop");
    });
    app.onError((error, req, res) => {
      retained = res;
      res.clearCookie("fresh");
      const late = () => res.clearCookie("late");
      const options = new Proxy({}, { ownKeys() {
        res.json({ toJSON() { assert.throws(late, /no longer open/); return "done"; } });
        return [];
      } });
      assert.throws(() => res.clearCookie("nested", options), /no longer open/);
      assert.throws(late, /no longer open/);
    });
  });
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 500 .*\r\n\r\n"done"$/s);
  assert.deepEqual(cookies(wire), ["fresh=; Max-Age=0; Path=/; " + expired]);
  assert.throws(() => retained.clearCookie("late"), /no longer open/);
});
