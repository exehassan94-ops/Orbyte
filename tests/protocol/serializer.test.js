import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeResponse, serializeStreamHead } from "../../src/http/serializer.js";

test("only the server selects stream framing", () => {
  for (const legacy of [true, false]) {
    const unknown = serializeStreamHead({}, legacy).toString();
    assert.doesNotMatch(unknown, /Content-Length/i);
    assert.equal(unknown.includes("Transfer-Encoding: chunked"), !legacy);
    assert.equal(unknown.includes("Connection: close"), legacy);
    for (const length of [0, 42]) {
      const fixed = serializeStreamHead({ length }, legacy).toString();
      assert.ok(fixed.includes("Content-Length: " + length));
      assert.doesNotMatch(fixed, /Transfer-Encoding/i);
    }
    for (const length of [null, -1, 0.5, Infinity, "1", 2 ** 53]) {
      assert.throws(() => serializeStreamHead({ length }, legacy), RangeError);
    }
    for (const status of [100, 103, 204, 205, 304]) {
      assert.throws(() => serializeStreamHead({ status }, legacy), RangeError);
    }
    for (const name of ["Transfer-Encoding", "Content-Length", "Trailer"]) {
      assert.throws(() => serializeStreamHead({ headers: { [name]: "1" } }, legacy), TypeError);
    }
  }
});

function withoutDate(options) {
  const wire = serializeResponse(options).toString("latin1");
  const date = wire.split("\r\n")[1];
  assert.match(date, /^Date: [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/);
  return wire.replace(date + "\r\n", "");
}

test("default response uses CRLF, a Date and explicit zero length", () => {
  assert.equal(withoutDate(), "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
});

test("serialized bytes preserve binary payloads and count encoded octets", () => {
  const body = Buffer.concat([Buffer.from("🌍"), Buffer.of(0, 255, 13, 10)]);
  const wire = serializeResponse({
    status: 201, headers: { "Content-Type": "application/octet-stream" }, body, close: true,
  });
  const boundary = wire.indexOf("\r\n\r\n");
  assert.ok(boundary > 0);
  const head = wire.toString("ascii", 0, boundary);
  assert.match(head, /^HTTP\/1\.1 201 Created\r\nDate: [^\r\n]+\r\nContent-Type: application\/octet-stream\r\nContent-Length: 8\r\nConnection: close$/);
  assert.deepEqual(wire.subarray(boundary + 4), body);
});

test("HEAD uses the GET representation length and omits bytes", () => {
  assert.equal(withoutDate({ method: "HEAD", body: Buffer.from("🌍") }),
    "HTTP/1.1 200 OK\r\nContent-Length: 4\r\n\r\n");
});

test("informational, 204 and 304 omit length while 205 signals zero", () => {
  for (const status of [100, 103, 204, 304]) {
    assert.doesNotMatch(withoutDate({ status }), /Content-Length/i);
  }
  assert.equal(withoutDate({ status: 205 }), "HTTP/1.1 205 Reset Content\r\nContent-Length: 0\r\n\r\n");
  for (const status of [100, 103, 204, 205, 304]) {
    assert.throws(() => serializeResponse({ status, body: Buffer.of(1) }), RangeError);
  }
});

test("known error statuses and extension statuses have valid status lines", () => {
  assert.match(withoutDate({ status: 404 }), /^HTTP\/1\.1 404 Not Found\r\n/);
  assert.match(withoutDate({ status: 500 }), /^HTTP\/1\.1 500 Internal Server Error\r\n/);
  assert.match(withoutDate({ status: 599 }), /^HTTP\/1\.1 599 \r\n/);
  for (const status of [99, 600, 201.1, NaN, "200", 101]) {
    assert.throws(() => serializeResponse({ status }), RangeError);
  }
  assert.throws(() => serializeResponse({ method: "CONNECT" }), RangeError);
});

test("Set-Cookie arrays produce distinct lines in order", () => {
  const headers = { "Set-Cookie": ["a=1", "b=2"] };
  assert.match(withoutDate({ headers }), /Set-Cookie: a=1\r\nSet-Cookie: b=2\r\n/);
});

test("invalid names, control characters and duplicate fields are rejected", () => {
  for (const headers of [
    { "Bad Name": "v" }, { "X:x": "v" }, { "X\r\nY": "v" },
    { X: "a\r\nInjected: yes" }, { X: "a\0b" }, { X: "\x7f" }, { X: "\u010a" },
    { X: "a", x: "b" }, { "Set-Cookie": ["ok", "\n"] }, { X: ["a"] }, new Map(),
  ]) assert.throws(() => serializeResponse({ headers }), TypeError);
});

test("callers cannot override framing or connection policy", () => {
  for (const name of ["content-LENGTH", "TRANSFER-Encoding", "Trailer", "Date",
    "Connection", "Keep-Alive", "Upgrade"]) {
    assert.throws(() => serializeResponse({ headers: { [name]: "x" } }), /Reserved/);
  }
  for (const options of [{ body: "x" }, { close: "false" }, { method: "HEAD " }]) {
    assert.throws(() => serializeResponse(options), TypeError);
  }
});
