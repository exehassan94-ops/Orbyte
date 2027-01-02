import assert from "node:assert/strict";
import { once } from "node:events";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { addRequestHelpers } from "../../src/http/request.js";
import { listen, message } from "../conformance/wire.js";

const body = wire => JSON.parse(wire.slice(wire.indexOf("\r\n\r\n") + 4));

test("cookies stay lazy during setup, enumeration and unrelated header access", () => {
  let reads = 0;
  class Headers extends Map {
    get(name) {
      if (name === "cookie") reads++;
      return super.get(name);
    }
  }
  const req = { headers: new Headers([["cookie", ["theme=dark"]], ["content-type", ["text/plain"]]]) };
  addRequestHelpers(req);
  assert.equal(reads, 0);
  assert.equal(req.get("Content-Type"), "text/plain");
  assert.ok(req.is("text/plain"));
  assert.ok(!Object.keys(req).includes("cookies"));
  assert.ok(!Object.hasOwn({ ...req }, "cookies"));
  assert.equal(JSON.stringify(req), '{"headers":{}}');
  assert.equal(reads, 0);
  assert.equal(req.getCookie("theme"), "dark");
  const snapshot = req.cookies;
  assert.equal(req.cookies, snapshot);
  assert.equal(req.getCookie("theme"), "dark");
  assert.equal(reads, 1);
});

test("first access snapshots current headers and keeps the cache after header mutation", () => {
  const req = { headers: new Map([["cookie", ["x=original"]]]) };
  addRequestHelpers(req);
  req.headers.set("cookie", ["x=before"]);
  const snapshot = req.cookies;
  req.headers.get("cookie")[0] = "x=after";
  assert.equal(req.get("Cookie"), "x=after");
  assert.equal(req.getCookie("x"), "before");
  assert.equal(req.cookies, snapshot);
  req.headers = new Map([["cookie", ["x=replacement"]]]);
  assert.equal(req.getCookie("x"), "before");
  assert.equal(req.get("Cookie"), "x=replacement");
  assert.throws(() => { req.cookies = {}; }, TypeError);
  assert.throws(() => { snapshot.x = "changed"; }, TypeError);
  assert.throws(() => Object.defineProperty(req, "cookies", { value: {} }), TypeError);
});

test("missing fields cache an isolated empty collection and invalid lookup names do not parse", () => {
  const first = { headers: new Map() };
  const second = { headers: new Map() };
  addRequestHelpers(first);
  addRequestHelpers(second);
  for (const name of [undefined, null, 1, {}, [], Symbol("private")]) {
    assert.throws(() => first.getCookie(name), { name: "TypeError", message: "Expected a cookie name string" });
  }
  first.headers.set("cookie", ["x=before"]);
  assert.equal(first.getCookie("x"), "before");
  const empty = second.cookies;
  second.headers.set("cookie", ["x=late"]);
  assert.equal(second.getCookie("x"), undefined);
  assert.equal(second.cookies, empty);
  assert.equal(Object.getPrototypeOf(empty), null);
  assert.ok(Object.isFrozen(empty));
  assert.notEqual(first.cookies, empty);
  const third = { headers: new Map() };
  addRequestHelpers(third);
  assert.notEqual(third.cookies, empty);
});

test("middleware and routes share cookies while get and getAll retain original fields", async t => {
  let snapshot;
  const fields = ["x=first; X=upper; empty=", "x=last; unicode=%E2%98%83"];
  const { exchange } = await listen(t, app => {
    app.use((req, _, next) => { snapshot = req.cookies; return next(); });
    app.get("/", (req, res) => {
      assert.equal(req.cookies, snapshot);
      assert.deepEqual(req.headers.get("cookie"), fields);
      assert.equal(req.get("COOKIE"), fields[0]);
      const all = req.getAll("Cookie");
      all.pop();
      assert.deepEqual(req.getAll("cookie"), fields);
      res.json([req.getCookie("x"), req.getCookie("X"), req.getCookie("empty"),
        req.getCookie("unicode"), req.getCookie("missing") ?? null]);
    });
  });
  assert.deepEqual(body(await exchange(message("GET /", fields.map(field => "Cookie: " + field + "\r\n").join("")))),
    ["first", "upper", "", "☃", null]);
});

test("malformed pairs and prototype keys remain safe over actual HTTP", async t => {
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    assert.equal(Object.getPrototypeOf(req.cookies), null);
    assert.ok(Object.isFrozen(req.cookies));
    res.json(req.cookies);
  }));
  const wire = await exchange(message("GET /", 'Cookie: bad; =empty; x="a;b"; x=%GG; x=last; __proto__=one; constructor=two; prototype=three; ctrl=%0D%0A\r\n'));
  assert.deepEqual(body(wire), JSON.parse('{"x":"%GG","__proto__":"one","constructor":"two","prototype":"three","ctrl":"%0D%0A"}'));
  assert.equal(Object.prototype.one, undefined);
});

test("concurrent handlers retain distinct snapshots across asynchronous middleware", { timeout: 5000 }, async t => {
  const gate = Promise.withResolvers();
  const snapshots = new Set();
  let arrived = 0;
  const { exchange } = await listen(t, app => {
    app.use(async (req, _, next) => {
      const snapshot = req.cookies;
      const value = req.getCookie("id");
      snapshots.add(snapshot);
      if (++arrived === 16) gate.resolve();
      await gate.promise;
      assert.equal(req.cookies, snapshot);
      assert.equal(req.getCookie("id"), value);
      await next();
    });
    app.get("/", (req, res) => res.json({ id: req.getCookie("id") ?? null }));
  });
  const responses = await Promise.all(Array.from({ length: 16 }, (_, i) =>
    exchange(message("GET /", i % 2 ? "Cookie: id=" + i + "\r\n" : ""))));
  assert.deepEqual(responses.map(wire => body(wire).id), Array.from({ length: 16 }, (_, i) => i % 2 ? String(i) : null));
  assert.equal(snapshots.size, 16);
});

test("pipelined requests do not reuse cookie state and retained requests stay unchanged", async t => {
  const retained = [];
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    retained.push(req);
    res.text(req.getCookie("id") ?? "none");
  }));
  const first = "GET / HTTP/1.1\r\nHost: local\r\nCookie: id=first\r\n\r\n";
  const middle = "GET / HTTP/1.1\r\nHost: local\r\n\r\n";
  const wire = await exchange(first + middle + message("GET /", "Cookie: id=last\r\n"));
  assert.match(wire, /\r\n\r\nfirstHTTP\/1.1 200 .*\r\n\r\nnoneHTTP\/1.1 200 .*\r\n\r\nlast$/s);
  assert.deepEqual(retained.map(req => req.getCookie("id")), ["first", undefined, "last"]);
  assert.equal(new Set(retained.map(req => req.cookies)).size, 3);
});

test("sequential keep-alive reuse creates a fresh cache after the previous response", async t => {
  const { connect } = await listen(t, app => app.get("/", (req, res) => res.empty({
    headers: { "X-Observed": req.getCookie("id") ?? "none" },
  })));
  const socket = connect();
  const closed = once(socket, "close");
  let pending = "";
  const heads = [];
  let ready = Promise.withResolvers();
  socket.on("data", chunk => {
    pending += chunk.toString();
    const end = pending.indexOf("\r\n\r\n");
    if (end !== -1) {
      heads.push(pending.slice(0, end));
      pending = pending.slice(end + 4);
      ready.resolve();
    }
  });
  for (const fields of ["Cookie: id=first\r\n", "", "Cookie: id=last\r\nConnection: close\r\n"]) {
    ready = Promise.withResolvers();
    socket.write("GET / HTTP/1.1\r\nHost: local\r\n" + fields + "\r\n");
    await Promise.race([ready.promise, closed.then(() => { if (heads.length < 3) throw new Error("Premature close"); })]);
  }
  await closed;
  assert.deepEqual(heads.map(head => head.match(/X-Observed: (\w+)/)[1]), ["first", "none", "last"]);
});

test("cookie parsing works before streaming body completion and ignores trailers", async t => {
  const entered = Promise.withResolvers();
  const { connect } = await listen(t, app => app.post("/", async (req, res) => {
    const snapshot = req.cookies;
    entered.resolve(req.getCookie("id"));
    const bytes = await buffer(req.stream);
    assert.equal(req.cookies, snapshot);
    assert.equal(req.getCookie("other"), undefined);
    res.json({ id: req.getCookie("id"), body: bytes.toString(), trailer: req.trailers.get("x-end") });
  }), { streamBodies: true });
  const socket = connect();
  const response = buffer(socket);
  socket.write("POST / HTTP/1.1\r\nHost: local\r\nCookie: id=upload\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n");
  assert.equal(await Promise.race([entered.promise, once(socket, "close").then(() => undefined)]), "upload");
  socket.write("2\r\nhi\r\n0\r\nX-End: other=trailer\r\n\r\n");
  assert.deepEqual(body((await response).toString()), { id: "upload", body: "hi", trailer: ["other=trailer"] });
});

test("cookie limits and forbidden raw bytes still fail before application dispatch", async t => {
  let dispatches = 0;
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    dispatches++;
    res.json(req.cookies);
  }), { limits: { maxHeaderBytes: 128 } });
  for (const control of ["\0", "\x7f", "\n"]) {
    assert.match(await exchange(message("GET /", "Cookie: a=x" + control + "y\r\n")), /^HTTP\/1.1 400 /);
  }
  assert.match(await exchange(message("GET /", "Cookie: a=" + "a".repeat(128) + "\r\n")), /^HTTP\/1.1 431 /);
  assert.equal(dispatches, 0);
  assert.deepEqual(body(await exchange(message("GET /", "Cookie: a=healthy\r\n"))), { a: "healthy" });
  assert.equal(dispatches, 1);
});

test("bounded malformed Cookie fields cannot corrupt later requests in a pipeline", async t => {
  let seed = 0x62650003;
  const random = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
  const alphabet = 'ab01=;"\\%, \t';
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    assert.equal(req.getCookie("sentinel"), "ok");
    assert.equal(Object.getPrototypeOf(req.cookies), null);
    res.text("ok");
  }));
  let input = "";
  for (let i = 0; i < 128; i++) {
    let field = "";
    for (let j = 0; j < 128; j++) field += alphabet[random(alphabet.length)];
    input += "GET / HTTP/1.1\r\nHost: local\r\nCookie: " + field + "; sentinel=ok\r\n" +
      (i === 127 ? "Connection: close\r\n" : "") + "\r\n";
  }
  const wire = await exchange(input);
  assert.equal(wire.match(/HTTP\/1.1 200 /g)?.length, 128);
  assert.equal(wire.match(/\r\n\r\nok/g)?.length, 128);
});
