import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { inspect } from "node:util";
import { logger } from "orbyte-server";
import { serializeCookie } from "../../src/http/cookies/serializer.js";
import { listen, message } from "../conformance/wire.js";

test("all prefix case variants enforce the same scope on writes and deletions", () => {
  for (const prefix of ["host", "secure"]) {
    for (let mask = 0; mask < 2 ** prefix.length; mask++) {
      const variant = [...prefix].map((c, i) => mask & (1 << i) ? c.toUpperCase() : c).join("");
      const name = "__" + variant + "-id";
      for (const clear of [false, true]) {
        const field = options => serializeCookie(name, "", options, clear);
        assert.throws(() => field({}), TypeError);
        if (prefix === "host") {
          assert.throws(() => field({ secure: true, domain: "example.test" }), TypeError);
          assert.throws(() => field({ secure: true, path: "/app" }), TypeError);
        }
        const expiry = clear ? "Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT" : "Path=/";
        assert.equal(field({ secure: true }), name + "=; " + expiry + "; Secure");
      }
    }
  }
});

test("seeded duplicate and delimiter fuzz stays isolated across four TCP pipelines", async t => {
  const { exchange } = await listen(t, app => app.get("/", async (req, res) => {
    const snapshot = req.cookies;
    await setImmediate();
    assert.equal(Object.getPrototypeOf(snapshot), null);
    assert.equal(req.cookies, snapshot);
    assert.equal(Object.keys(snapshot).length, 1);
    const [name] = Object.keys(snapshot);
    res.cookie(name, req.getCookie(name)).clearCookie("old").text("ok");
  }));
  let seed = 0x62650006;
  const alphabet = [";", "=", "%", "+", ",", " ", '"', "\\", "é", "🎯", "%0D%0A", "\u2028"];
  await Promise.all(Array.from({ length: 4 }, async (_, socket) => {
    let input = "";
    const expected = [];
    for (let i = 0; i < 32; i++) {
      const name = ["__proto__", "constructor", "toString", "id"][i % 4];
      let value = socket + "-" + i + "-";
      for (let j = 0; j < 16; j++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        value += alphabet[(seed >>> 16) % alphabet.length];
      }
      const pair = name + "=" + encodeURIComponent(value);
      input += "GET / HTTP/1.1\r\nHost: local\r\nCookie: " + name + "=bad space; " + pair +
        "\r\nCookie: " + name + "=later\r\n" + (i === 31 ? "Connection: close\r\n" : "") + "\r\n";
      expected.push([pair + "; Path=/", "old=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT"]);
    }
    const responses = (await exchange(input)).split("HTTP/1.1 200 ");
    assert.equal(responses.shift(), "");
    assert.equal(responses.length, expected.length);
    for (const [index, response] of responses.entries()) {
      assert.ok(response.endsWith("\r\n\r\nok"));
      const fields = [...response.matchAll(/\r\nSet-Cookie: ([^\r\n]*)/gi)].map(match => match[1]);
      assert.deepEqual(fields, expected[index]);
    }
  }));
});

test("dense Cookie fields respect exact byte and field limits before dispatch", async t => {
  const counts = [];
  const { exchange } = await listen(t, app => app.get("/", (req, res) => {
    counts.push(Object.keys(req.cookies).length);
    res.text("ok");
  }), { limits: { maxHeaderBytes: 16384, maxFields: 100 } });
  const dense = Array.from({ length: 2000 }, (_, i) => "k" + i + "=;").join("");
  const base = message("GET /", "Cookie: " + dense + "pad=\r\n");
  const remaining = 16384 - Buffer.byteLength(base.slice(base.indexOf("\r\n") + 2));
  const padded = n => message("GET /", "Cookie: " + dense + "pad=" + "a".repeat(n) + "\r\n");
  assert.match(await exchange(padded(remaining)), /^HTTP\/1.1 200 /);
  assert.match(await exchange(padded(remaining + 1)), /^HTTP\/1.1 431 /);
  const repeated = n => message("GET /", "Cookie: id=first\r\n".repeat(n));
  assert.match(await exchange(repeated(99)), /^HTTP\/1.1 431 /);
  assert.match(await exchange(repeated(98)), /^HTTP\/1.1 200 /);
  assert.deepEqual(counts, [2001, 1]);
});

test("cookie validation failures discard pending fields and keep values out of diagnostics", async t => {
  const logs = [];
  const errors = [];
  const marker = "synthetic-cookie-marker";
  const { exchange } = await listen(t, app => {
    app.use(logger({ write: entry => logs.push(entry) }));
    app.get("/", (req, res) => {
      const value = req.getCookie("id");
      if (!value) return res.text("healthy");
      res.cookie("pending", value);
      if (req.getCookie("clear")) res.clearCookie("id", { path: "/" + value + "; Secure" });
      else res.cookie("id", value + "\r\n");
    });
  }, {
    logger: { info(...args) { logs.push(args); }, error(...args) { errors.push(args); } },
    onEvent(event) { logs.push(event); },
  });
  for (const extra of ["", "; clear=yes"]) {
    const wire = await exchange(message("GET /", "Cookie: id=" + marker + extra + "\r\n"));
    assert.match(wire, /^HTTP\/1.1 500 .*Content-Length: 0\r\nConnection: close\r\n\r\n$/s);
    assert.doesNotMatch(wire, /set-cookie:/i);
    assert.ok(!wire.includes(marker));
  }
  const healthy = await exchange(message("GET /"));
  assert.match(healthy, /^HTTP\/1.1 200 .*\r\n\r\nhealthy$/s);
  assert.doesNotMatch(healthy, /set-cookie:/i);
  assert.deepEqual(errors.map(args => args[2]), ["HANDLER_FAILED", "HANDLER_FAILED"]);
  assert.ok(logs.length > 0);
  assert.ok(!inspect([logs, errors], { depth: null, showHidden: true }).includes(marker));
});
