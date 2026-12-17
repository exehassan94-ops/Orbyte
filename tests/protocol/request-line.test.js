import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestLineParser, RequestLineError } from "../../src/http/parser/request-line.js";

const line = Buffer.from("X-read /a%2Fb?a=1&a=2? HTTP/1.1\r\n");
const tail = Buffer.from("Host: localhost\r\n\r\n\x00\xff", "latin1");

test("every split before LF preserves the parsed fields and trailing bytes", () => {
  for (let i = 0; i < line.length; i++) {
    const parser = new RequestLineParser();
    assert.equal(parser.push(line.subarray(0, i)), null);
    const result = parser.push(Buffer.concat([line.subarray(i), tail]));
    assert.deepEqual(result, {
      method: "X-read", target: "/a%2Fb?a=1&a=2?", version: "1.1",
      path: "/a%2Fb", query: "a=1&a=2?", remainder: tail,
    });
    assert.throws(() => parser.push(line), { code: "PARSER_CLOSED" });
  }
});

test("single-byte reads on independent streams and exact line limit", () => {
  const parser = new RequestLineParser({ maxLineBytes: line.length });
  for (const byte of line.subarray(0, -1)) {
    assert.equal(parser.push(Buffer.of(byte)), null);
  }
  const other = new RequestLineParser();
  assert.equal(other.push(Buffer.from("OPTIONS * HTTP/1.1\r\n")).target, "*");
  assert.equal(parser.push(Buffer.of(10)).method, "X-read");
  parser.end();
});

test("limit counts CRLF and excludes the following bytes", () => {
  const parser = new RequestLineParser({ maxLineBytes: line.length });
  assert.deepEqual(parser.push(Buffer.concat([line, tail])).remainder, tail);
  const small = new RequestLineParser({ maxLineBytes: line.length - 1 });
  assert.throws(() => small.push(line.subarray(0, -2)), { code: "LINE_TOO_LONG" });
  assert.throws(() => new RequestLineParser({ maxLineBytes: 1 }), RangeError);
});

test("clean EOF and truncated lines are distinct", () => {
  new RequestLineParser().end();
  for (const size of [1, line.length - 2, line.length - 1]) {
    const parser = new RequestLineParser();
    parser.push(line.subarray(0, size));
    assert.throws(() => parser.end(), { code: "INCOMPLETE_REQUEST_LINE" });
  }
});

test("absent and empty queries are distinct", () => {
  for (const [target, query] of [["/", null], ["/?", ""]]) {
    const parser = new RequestLineParser();
    const result = parser.push(Buffer.from("GET " + target + " HTTP/1.1\r\n"));
    assert.equal(result.query, query);
  }
});

test("malformed and unsupported inputs fail closed", () => {
  for (const [input, code] of [
    ["GET  / HTTP/1.1", "INVALID_REQUEST_LINE"],
    ["GE(T / HTTP/1.1", "INVALID_METHOD"],
    ["GET\t/ HTTP/1.1", "INVALID_BYTE"],
    ["GET /\x00 HTTP/1.1", "INVALID_BYTE"],
    ["\xc7ET / HTTP/1.1", "INVALID_BYTE"],
    ["GET / HTTP/1.1\n", "INVALID_LINE_ENDING"],
    ["GET / HTTP/1.1\rX", "INVALID_LINE_ENDING"],
    ["GET / HTTP/1.10", "INVALID_VERSION"],
    ["GET / HTTP/1.2", "UNSUPPORTED_VERSION"],
    ["GET /#frag HTTP/1.1", "INVALID_TARGET"],
    ["GET /%xy HTTP/1.1", "INVALID_TARGET"],
    ["GET * HTTP/1.1", "INVALID_TARGET"],
    ["CONNECT example.org:443 HTTP/1.1", "UNSUPPORTED_TARGET_FORM"],
    ["GET http://user@example.org/ HTTP/1.1", "INVALID_TARGET"],
    ["GET http:/// HTTP/1.1", "INVALID_TARGET"],
    ["GET https://local:65536/ HTTP/1.1", "INVALID_TARGET"],
    ["GET http://local/path#fragment HTTP/1.1", "INVALID_TARGET"],
  ]) {
    const parser = new RequestLineParser();
    assert.throws(() => parser.push(Buffer.from(input + "\r\n", "latin1")),
      (error) => error instanceof RequestLineError && error.code === code, input);
    assert.throws(() => parser.push(line), { code: "PARSER_CLOSED" });
  }
});
