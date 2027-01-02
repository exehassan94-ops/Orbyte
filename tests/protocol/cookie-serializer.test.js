import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeCookie } from "../../src/http/cookies/serializer.js";
import { parseCookies } from "../../src/http/cookies/parser.js";
import { serializeResponse } from "../../src/http/serializer.js";
import { listen, message } from "../conformance/wire.js";

test("defaults produce one field value with Path=/ and no implicit security flags", () => {
  assert.equal(serializeCookie("theme", "dark"), "theme=dark; Path=/");
  assert.equal(serializeCookie("empty", "", Object.create(null)), "empty=; Path=/");
  assert.equal(serializeCookie("theme", "dark", { secure: false, httpOnly: false }), "theme=dark; Path=/");
});

test("all supported attributes serialize in deterministic order", () => {
  const options = Object.freeze({ httpOnly: true, secure: true, sameSite: "strict", path: "/login",
    domain: ".EXAMPLE.com", maxAge: 604800000, expires: new Date("2030-01-02T03:04:05.999Z") });
  assert.equal(serializeCookie("refreshToken", "example", options),
    "refreshToken=example; Max-Age=604800; Domain=example.com; Path=/login; " +
    "Expires=Wed, 02 Jan 2030 03:04:05 GMT; HttpOnly; Secure; SameSite=Strict");
  assert.equal(options.domain, ".EXAMPLE.com");
  assert.equal(options.maxAge, 604800000);
  assert.equal(options.expires.getUTCMilliseconds(), 999);
});

test("values encode delimiters and Unicode and round trip through the native parser", () => {
  for (const value of ["", "☃😀", "a=b;c", '"\\,', "a b+c%2F", "!#$%&'()*+-./:<=>?@[]^_`{|}~"]) {
    const serialized = serializeCookie("name", value);
    assert.equal(serialized, "name=" + encodeURIComponent(value) + "; Path=/");
    assert.equal(parseCookies([serialized.split(";", 1)[0]]).name, value);
  }
});

test("names require string tokens and reject separators, Unicode and empty names", () => {
  for (const name of ["", "a=b", "a;b", "a:b", "a/b", "a b", "a\t", "a\n", "é", null, 1, {}, []]) {
    assert.throws(() => serializeCookie(name, "value"), { name: "TypeError", message: "Invalid cookie name" });
  }
  for (const name of ["__proto__", "constructor", "prototype", "!#$%&'*+.^_`|~09AZaz-"]) {
    assert.equal(serializeCookie(name, "ok"), name + "=ok; Path=/");
  }
});

test("all control bytes are rejected in names, values and attributes at every boundary", () => {
  for (let code = 0; code <= 0x9f; code++) {
    if (code >= 0x20 && code < 0x7f) continue;
    const control = String.fromCharCode(code);
    for (const value of [control + "a", "a" + control, "a" + control + "b"]) {
      assert.throws(() => serializeCookie(value, "ok"), TypeError);
      assert.throws(() => serializeCookie("name", value), TypeError);
      assert.throws(() => serializeCookie("name", "ok", { domain: value }), TypeError);
      assert.throws(() => serializeCookie("name", "ok", { path: "/" + value }), TypeError);
    }
  }
});

test("invalid Unicode and unexpected values are rejected without coercion", () => {
  const hostile = { toString() { throw new Error("secret"); }, valueOf() { throw new Error("secret"); } };
  for (const value of [undefined, null, 123, false, 1n, Symbol("secret"), hostile, [], Buffer.from("x"), "\ud800", "x\udc00"]) {
    assert.throws(() => serializeCookie("name", value), error => error instanceof TypeError && !error.message.includes("secret"));
  }
});

test("options must be plain data properties with only supported keys", () => {
  for (const options of [null, [], "x", 1, true, new Date(), new Map(), Object.create({ secure: true })]) {
    assert.throws(() => serializeCookie("name", "value", options), TypeError);
  }
  for (const key of ["signed", "encode", "partitioned", "priority", "__proto__", "constructor", Symbol("secret")]) {
    const options = Object.create(null);
    Object.defineProperty(options, key, { value: true });
    assert.throws(() => serializeCookie("name", "value", options),
      { name: "TypeError", message: "Unsupported cookie option" });
  }
  let reads = 0;
  const getter = { get secure() { reads++; throw new Error("secret"); } };
  assert.throws(() => serializeCookie("name", "value", getter),
    { name: "TypeError", message: "Cookie options must be data properties" });
  assert.equal(reads, 0);
  const options = Object.create(null);
  Object.defineProperty(options, "secure", { value: true });
  assert.equal(serializeCookie("name", "value", options), "name=value; Path=/; Secure");
});

test("security flags require booleans and SameSite uses a strict lowercase enum", () => {
  for (const key of ["secure", "httpOnly"]) {
    for (const value of [null, 0, 1, "true", "false", {}, []]) {
      assert.throws(() => serializeCookie("name", "value", { [key]: value }), TypeError);
    }
  }
  for (const sameSite of ["", "Strict", "LAX", "None", "strict; Secure", true, null, 1, {}]) {
    assert.throws(() => serializeCookie("name", "value", { sameSite, secure: true }), TypeError);
  }
  for (const [sameSite, output] of [["strict", "Strict"], ["lax", "Lax"], ["none", "None"]]) {
    assert.equal(serializeCookie("name", "value", { sameSite, secure: true }), "name=value; Path=/; Secure; SameSite=" + output);
  }
  for (const secure of [undefined, false]) {
    assert.throws(() => serializeCookie("name", "value", { sameSite: "none", secure }),
      { name: "TypeError", message: "SameSite=None requires Secure" });
  }
});

test("domain normalization accepts ASCII labels with exact length boundaries", () => {
  const max = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
  assert.equal(max.length, 253);
  for (const domain of ["localhost", "127.0.0.1", "xn--bcher-kva.example", "a-b.example", max]) {
    assert.equal(serializeCookie("n", "v", { domain: "." + domain.toUpperCase() }), "n=v; Domain=" + domain + "; Path=/");
  }
  for (const domain of ["", ".", "..example.com", "example.com.", "a..b", "-a.com", "a-.com", "a_b.com",
    "a:80", "a/b", "a; Secure", "a=b", "a b", "bücher.example", "a".repeat(64), max + "e", null, 1, {}]) {
    assert.throws(() => serializeCookie("n", "v", { domain }), TypeError);
  }
});

test("paths remain explicit ASCII attributes and cannot inject new attributes", () => {
  for (const path of ["/", "/api", "/a%20b", "/a b", "/a?b=c"]) {
    assert.equal(serializeCookie("n", "v", { path }), "n=v; Path=" + path);
  }
  for (const path of ["", "relative", "/a; Secure", "/a ", "/é", null, 1, {}, []]) {
    assert.throws(() => serializeCookie("n", "v", { path }), TypeError);
  }
});

test("Max-Age converts integer milliseconds to floored seconds without changing input", () => {
  for (const [maxAge, seconds] of [[0, 0], [1, 0], [999, 0], [1000, 1], [1999, 1],
    [604800000, 604800], [Number.MAX_SAFE_INTEGER, 9007199254740]]) {
    assert.equal(serializeCookie("n", "v", { maxAge }), "n=v; Max-Age=" + seconds + "; Path=/");
  }
  for (const maxAge of [-1, -0.5, 0.5, 1000.1, Infinity, -Infinity, NaN, 2 ** 53, "1000", null, 1n, {}]) {
    assert.throws(() => serializeCookie("n", "v", { maxAge }), RangeError);
  }
});

test("expiration dates use UTC, reject invalid years and cannot override formatting", () => {
  for (const text of ["1601-01-01T00:00:00.000Z", "1970-01-01T00:00:00.000Z", "9999-12-31T23:59:59.999Z"]) {
    const date = new Date(text);
    assert.equal(serializeCookie("n", "v", { expires: date }), "n=v; Path=/; Expires=" + date.toUTCString());
  }
  for (const expires of [new Date(NaN), new Date("1600-12-31T23:59:59Z"), new Date("+010000-01-01T00:00:00Z")]) {
    assert.throws(() => serializeCookie("n", "v", { expires }), RangeError);
  }
  for (const expires of [null, 0, "2030-01-01", {}, Object.create(Date.prototype), new Proxy(new Date(), {})]) {
    assert.throws(() => serializeCookie("n", "v", { expires }), TypeError);
  }
  const date = new Date(0);
  date.getTime = date.toUTCString = () => { throw new Error("secret"); };
  assert.equal(serializeCookie("n", "v", { expires: date, maxAge: 0 }),
    "n=v; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
});

test("Secure and Host prefixes enforce scope rules including mixed case", () => {
  for (const prefix of ["__Secure-", "__secure-", "__SECURE-", "__SeCuRe-"]) {
    assert.throws(() => serializeCookie(prefix + "id", "v"), TypeError);
    assert.match(serializeCookie(prefix + "id", "v", { secure: true, path: "/api", domain: "example.com" }), /; Secure$/);
  }
  for (const prefix of ["__Host-", "__host-", "__HOST-", "__HoSt-"]) {
    for (const options of [{}, { secure: false }, { secure: true, path: "/api" }, { secure: true, domain: "example.com" }]) {
      assert.throws(() => serializeCookie(prefix + "id", "v", options), TypeError);
    }
    assert.equal(serializeCookie(prefix + "id", "v", { secure: true }), prefix + "id=v; Path=/; Secure");
  }
  assert.equal(serializeCookie("host-id", "v"), "host-id=v; Path=/");
});

test("literal encoded attacks stay data and raw HTTP has independent Set-Cookie fields", () => {
  const first = serializeCookie("a", "%0D%0ASet-Cookie:evil=1; Domain=evil", { expires: new Date(0) });
  const second = serializeCookie("b", "v", { secure: true, sameSite: "none" });
  const wire = serializeResponse({ headers: { "Set-Cookie": [first, second] } }).toString("ascii");
  assert.deepEqual(wire.split("\r\n").filter(line => line.startsWith("Set-Cookie:")),
    ["Set-Cookie: " + first, "Set-Cookie: " + second]);
  assert.equal(first.split("; ").length, 3);
  assert.ok(first.startsWith("a=%250D%250ASet-Cookie%3Aevil%3D1%3B%20Domain%3Devil;"));
});

test("validation errors omit names, values and unknown option keys", () => {
  const secret = "private-token-never-log";
  for (const args of [[secret + ";", "v"], ["n", secret + "\n"], ["n", secret, { domain: secret + ";" }],
    ["n", secret, { [secret]: true }], ["n", secret, { path: secret }]]) {
    assert.throws(() => serializeCookie(...args), error => error instanceof TypeError && !error.message.includes(secret));
  }
});

test("generated cookies reach local TCP clients through existing response headers", async t => {
  const cookies = [serializeCookie("a", "☃", { expires: new Date(0) }),
    serializeCookie("b", "two", { secure: true, httpOnly: true, sameSite: "strict" })];
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.json({ ok: true }, { headers: { "Set-Cookie": cookies } });
  }));
  const wire = await exchange(message("GET /"));
  assert.deepEqual(wire.split("\r\n").filter(line => line.startsWith("Set-Cookie:")),
    cookies.map(cookie => "Set-Cookie: " + cookie));
  assert.match(wire, /\r\n\r\n\{"ok":true\}$/);
});

test("serialization failures follow existing error handling and leave subsequent requests healthy", async t => {
  const { exchange } = await listen(t, app => {
    app.get("/bad", (_, res) => res.setHeader("Set-Cookie", serializeCookie("n", "private\r\nInjected: yes")));
    app.get("/", (_, res) => res.text("healthy"));
  });
  const failed = await exchange(message("GET /bad"));
  assert.match(failed, /^HTTP\/1.1 500 /);
  assert.doesNotMatch(failed, /private|Injected|Set-Cookie/i);
  assert.match(await exchange(message("GET /")), /^HTTP\/1.1 200 .*\r\n\r\nhealthy$/s);
});

test("bounded deterministic malformed options and Unicode round trips never emit injected fields", () => {
  let seed = 0x62650002;
  const random = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
  const pool = [null, true, false, -1, 0, 0.5, NaN, Infinity, "", "strict", "none", "/", "example.com",
    "x\r\nInjected: yes", "x; Secure", "\ud800", {}, [], new Date(NaN), undefined];
  const keys = ["path", "domain", "sameSite", "maxAge", "expires", "httpOnly", "secure", "unknown"];
  for (let i = 0; i < 3000; i++) {
    const options = Object.create(null);
    for (let j = 0; j < 3; j++) options[keys[random(keys.length)]] = pool[random(pool.length)];
    let field;
    try { field = serializeCookie("fuzz", "safe", options); }
    catch (error) { assert.ok(error instanceof TypeError || error instanceof RangeError); continue; }
    assert.doesNotMatch(field, /[^\x20-\x7e]/);
    const wire = serializeResponse({ headers: { "Set-Cookie": field } }).toString("ascii");
    assert.equal(wire.split("\r\n").filter(line => line.startsWith("Set-Cookie:")).length, 1);
    assert.doesNotMatch(wire, /Injected/);
  }
  for (let i = 0; i < 1000; i++) {
    const point = 0xa0 + random(0x10ffff - 0xa0);
    if (point >= 0xd800 && point <= 0xdfff) continue;
    const value = String.fromCodePoint(point) + "=%;+" + i;
    const pair = serializeCookie("n", value).split(";", 1)[0];
    assert.equal(parseCookies([pair]).n, value);
  }
});
