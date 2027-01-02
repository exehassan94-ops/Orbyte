import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCookies } from "../../src/http/cookies/parser.js";
import { HeaderParser } from "../../src/http/parser/header-parser.js";
import { RequestParser } from "../../src/http/parser/request-parser.js";

function expected(entries) {
  return Object.assign(Object.create(null), entries);
}

test("missing and empty Cookie fields produce isolated frozen safe collections", () => {
  for (const fields of [undefined, [], [""], [" \t ; ;\t"]]) {
    const cookies = parseCookies(fields);
    assert.deepEqual(cookies, expected({}));
    assert.ok(Object.isFrozen(cookies));
    assert.equal(cookies.missing, undefined);
    assert.throws(() => { cookies.extra = "changed"; }, TypeError);
  }
  assert.notEqual(parseCookies(), parseCookies());
});

test("multiple pairs preserve empty values, equals signs and only permitted whitespace", () => {
  assert.deepEqual(parseCookies(["\ttheme = dark\t; token=a=b==; empty=; quoted=\"\"; lang=en"]),
    expected({ theme: "dark", token: "a=b==", empty: "", quoted: "", lang: "en" }));
  assert.deepEqual(parseCookies(["bad name=x; a=has space; b=has\ttab; \u00a0c=x; d=y\u00a0; ok=yes"]),
    expected({ ok: "yes" }));
});

test("quoted values lose one outer pair without unescaping or quoted separators", () => {
  assert.deepEqual(parseCookies(['a="one=two"; b="a\\b"; c="a;b"; d="unterminated; e=tail"; ok=yes']),
    expected({ a: "one=two", ok: "yes" }));
  assert.deepEqual(parseCookies(['a=""""; b="; c=x"; d="a b"']), expected({}));
  // A quote cannot hide the next semicolon-delimited pair.
  assert.deepEqual(parseCookies(['bad="unterminated; next=ok']), expected({ next: "ok" }));
});

test("first valid duplicate wins across fields and names remain case sensitive", () => {
  const fields = ["x=bad value; x=first; x=last; X=upper", "x=other; y=; y=not-empty"];
  assert.deepEqual(parseCookies(fields), expected({ x: "first", X: "upper", y: "" }));
  assert.deepEqual(fields, ["x=bad value; x=first; x=last; X=upper", "x=other; y=; y=not-empty"]);
});

test("percent decoding occurs once, keeps plus, and supports encoded Unicode", () => {
  assert.deepEqual(parseCookies(["a=%E2%98%83; b=a+b; c=a%20b; d=%252F; e=%3B%3D; f=%22"]),
    expected({ a: "☃", b: "a+b", c: "a b", d: "%2F", e: ";=", f: '"' }));
  assert.deepEqual(parseCookies(["%61=value; raw=☃"]), expected({ "%61": "value" }));
});

test("invalid percent escapes and invalid UTF-8 remain opaque without partial decoding", () => {
  for (const value of ["%", "%2", "%GG", "%C0%AF", "%ED%A0%80", "%F4%90%80%80", "%FF", "%41%GG"]) {
    assert.equal(parseCookies(["x=" + value]).x, value);
  }
});

test("raw controls are skipped and encoded controls are retained without decoding", () => {
  for (let code = 0; code <= 0x9f; code++) {
    if (code >= 0x20 && code < 0x7f) continue;
    const char = String.fromCharCode(code);
    assert.deepEqual(parseCookies(["x=a" + char + "b; ok=yes"]), expected({ ok: "yes" }));
    const encoded = encodeURIComponent(char);
    assert.equal(parseCookies(["x=a" + encoded + "b"]).x, "a" + encoded + "b");
  }
});

test("controls at token boundaries cannot pass end-of-string validation", () => {
  for (let code = 0; code <= 0x9f; code++) {
    if ((code >= 0x20 && code < 0x7f) || code === 9) continue;
    const char = String.fromCharCode(code);
    for (const pair of ["x" + char + "=bad", char + "x=bad", "x=bad" + char, "x=" + char + "bad"]) {
      assert.deepEqual(parseCookies([pair + "; x=valid"]), expected({ x: "valid" }));
    }
  }
});

test("malformed separators and invalid names cannot hide subsequent valid pairs", () => {
  assert.deepEqual(parseCookies([";;;missing; =bad; a,b=1; a:b=2; a/b=3; good=x; another=y,z; end=z;"]),
    expected({ good: "x", end: "z" }));
  const name = "!#$%&'*+.^_`|~09AZaz-";
  assert.equal(parseCookies([name + "=ok"])[name], "ok");
});

test("prototype-related names remain ordinary own data without pollution", () => {
  const cookies = parseCookies(["__proto__=one; constructor=two; prototype=three; toString=four; hasOwnProperty=five"]);
  assert.equal(Object.getPrototypeOf(cookies), null);
  assert.deepEqual(Object.keys(cookies), ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"]);
  assert.equal(cookies.__proto__, "one");
  assert.equal(cookies.constructor, "two");
  assert.equal(cookies.prototype, "three");
  assert.equal(cookies.toString, "four");
  assert.equal(cookies.hasOwnProperty, "five");
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  assert.equal(Object.prototype.one, undefined);
});

test("unexpected input types are rejected without coercion or reflecting data", () => {
  const hostile = { toString() { throw new Error("must not coerce"); } };
  for (const fields of [null, "x=1", 1, true, hostile, new Map(), Buffer.from("x=1")]) {
    assert.throws(() => parseCookies(fields), { name: "TypeError", message: "Expected Cookie fields as an array of strings" });
  }
  for (const field of [null, undefined, 1, true, hostile, [], Symbol("private")]) {
    assert.throws(() => parseCookies([field]), { name: "TypeError", message: "Expected a Cookie field string" });
  }
  assert.throws(() => parseCookies(new Array(1)), TypeError);
});

test("repeated HTTP Cookie fields retain their order and original header semantics", () => {
  const wire = Buffer.from("GET / HTTP/1.1\r\nHost: local\r\nCookie: x=first; a=1\r\ncOOkie: x=second; b=2\r\n\r\n");
  for (let split = 0; split <= wire.length; split++) {
    const parser = new RequestParser();
    const first = parser.push(wire.subarray(0, split));
    const { request } = first ?? parser.push(wire.subarray(split));
    const fields = request.headers.get("cookie");
    assert.deepEqual(parseCookies(fields), expected({ x: "first", a: "1", b: "2" }));
    assert.deepEqual(fields, ["x=first; a=1", "x=second; b=2"]);
  }
});

test("thousands of pairs fit existing header budgets and boundary limits still apply", () => {
  const pairs = Array.from({ length: 2000 }, (_, i) => "c" + i + "=").join(";");
  const base = "Host: local\r\nCookie: " + pairs;
  const wire = Buffer.from(base + " ".repeat(16384 - base.length - 4) + "\r\n\r\n");
  assert.equal(wire.length, 16384);
  const { headers } = new HeaderParser().push(wire);
  const cookies = parseCookies(headers.get("cookie"));
  assert.equal(Object.keys(cookies).length, 2000);
  assert.equal(cookies.c0, "");
  assert.equal(cookies.c1999, "");
  assert.throws(() => new HeaderParser({ maxHeaderBytes: wire.length - 1 }).push(wire),
    { code: "HEADERS_TOO_LARGE" });
  const fields = Buffer.from("Host: local\r\nCookie: a=1\r\nCookie: b=2\r\n\r\n");
  assert.throws(() => new HeaderParser({ maxFields: 2 }).push(fields), { code: "TOO_MANY_FIELDS" });
});

test("bounded deterministic valid round trips and malformed fuzz preserve invariants", () => {
  let seed = 0x51c00c1e;
  function random(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  const alphabet = ['a', 'Z', '0', '=', ';', '"', '\\', '%', ' ', '\t', '\r', '\n', '\0', '\x7f', '☃', '\ud800', '+'];
  for (let sample = 0; sample < 2000; sample++) {
    let malformed = "";
    for (let i = 0, length = random(256); i < length; i++) malformed += alphabet[random(alphabet.length)];
    const input = [malformed, "sentinel=ok"];
    const cookies = parseCookies(input);
    assert.equal(Object.getPrototypeOf(cookies), null);
    assert.ok(Object.isFrozen(cookies));
    assert.equal(cookies.sentinel, "ok");
    assert.deepEqual(parseCookies(input), cookies);
    for (const [name, value] of Object.entries(cookies)) {
      assert.match(name, /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/);
      assert.doesNotMatch(value, /[\x00-\x1f\x7f-\x9f]/);
    }
    const value = "☃/=" + random(100000) + ";%+";
    assert.equal(parseCookies(["roundtrip=" + encodeURIComponent(value)]).roundtrip, value);
  }
});

test("long malformed fields and duplicate storms do not corrupt subsequent calls", () => {
  const fields = [";".repeat(16000), "missing".repeat(2000), "same=first;" + "same=next;".repeat(1500)];
  assert.deepEqual(parseCookies(fields), expected({ same: "first" }));
  assert.deepEqual(parseCookies(["same=independent"]), expected({ same: "independent" }));
  assert.deepEqual(parseCookies(), expected({}));
});
