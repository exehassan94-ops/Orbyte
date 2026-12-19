import assert from "node:assert/strict";
import { test } from "node:test";
import { binary, empty, html, json, text } from "../../src/http/response.js";

function unpack(wire) {
  assert.ok(Buffer.isBuffer(wire));
  const boundary = wire.indexOf("\r\n\r\n");
  assert.ok(boundary > 0);
  return {
    lines: wire.toString("ascii", 0, boundary).split("\r\n"),
    body: wire.subarray(boundary + 4),
  };
}

test("text counts UTF-8 bytes and preserves status, headers and close policy", () => {
  const headers = Object.freeze({ "X-Test": "yes" });
  const { lines, body } = unpack(text("Hi 🌍", { status: 201, headers, close: true }));
  assert.equal(lines[0], "HTTP/1.1 201 Created");
  assert.ok(lines.includes("Content-Type: text/plain; charset=utf-8"));
  assert.ok(lines.includes("Content-Length: 7"));
  assert.ok(lines.includes("X-Test: yes"));
  assert.ok(lines.includes("Connection: close"));
  assert.equal(body.toString(), "Hi 🌍");
});

test("HTML preserves markup and HEAD reports the equivalent byte length", () => {
  const markup = "<p>café</p>";
  const get = unpack(html(markup));
  const head = unpack(html(markup, { method: "HEAD" }));
  assert.equal(get.body.toString(), markup);
  for (const { lines } of [get, head]) {
    assert.ok(lines.includes("Content-Type: text/html; charset=utf-8"));
    assert.ok(lines.includes("Content-Length: " + get.body.length));
  }
  assert.equal(head.body.length, 0);
});

test("JSON encodes objects, strings and falsy values", () => {
  for (const value of [{ items: ["🌍", 1] }, "hello", null, false, 0]) {
    const { lines, body } = unpack(json(value));
    assert.ok(lines.includes("Content-Type: application/json"));
    assert.ok(lines.includes("Content-Length: " + body.length));
    assert.deepEqual(JSON.parse(body.toString()), value);
  }
});

test("UTF-8 helpers preserve large payloads and HEAD lengths across encoding boundaries", () => {
  for (const input of ["", "🙂\ud800", "é".repeat(524288)]) {
    for (const helper of [text, html, json]) {
      const expected = Buffer.from(helper === json ? JSON.stringify(input) : input);
      const get = unpack(helper(input));
      const head = unpack(helper(input, { method: "HEAD" }));
      assert.deepEqual(get.body, expected);
      assert.equal(head.body.length, 0);
      for (const response of [get, head]) {
        assert.ok(response.lines.includes("Content-Length: " + expected.length));
      }
    }
  }
});

test("JSON rejects unsupported roots and circular references", () => {
  const cycle = {};
  cycle.self = cycle;
  for (const value of [undefined, Symbol(), 1n, cycle]) {
    assert.throws(() => json(value), TypeError);
  }
});

test("binary preserves arbitrary bytes with default and custom media types", () => {
  const bytes = Buffer.of(0, 255, 13, 10, 13, 10);
  for (const type of [undefined, "image/png"]) {
    const { lines, body } = unpack(binary(bytes, type));
    assert.deepEqual(body, bytes);
    assert.ok(lines.includes("Content-Type: " + (type ?? "application/octet-stream")));
  }
});

test("empty defaults to 204 and supports an explicit zero-length 200", () => {
  const { lines, body } = unpack(empty());
  assert.equal(lines[0], "HTTP/1.1 204 No Content");
  assert.equal(lines.some((line) => line.startsWith("Content-")), false);
  assert.equal(body.length, 0);
  assert.ok(unpack(empty({ status: 200 })).lines.includes("Content-Length: 0"));
  assert.throws(() => text("unexpected", { status: 204 }), RangeError);
});

test("helpers reject invalid input and prevent conflicting metadata", () => {
  for (const call of [
    () => text(42), () => html(null), () => binary("data"),
    () => binary(Buffer.alloc(0), "image/png\r\nX: bad"),
    () => binary(Buffer.alloc(0), "invalid"),
    () => text("ok", { headers: { "content-TYPE": "text/html" } }),
    () => json({}, { headers: { "Content-Length": "1" } }),
    () => html("", { headers: new Map() }),
  ]) assert.throws(call, TypeError);
});
