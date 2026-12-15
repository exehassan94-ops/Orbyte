import assert from "node:assert/strict";
import { test } from "node:test";
import { HeaderError, HeaderParser } from "../../src/http/parser/header-parser.js";
import { RequestLineParser } from "../../src/http/parser/request-line.js";

const host = "Host: localhost:8080\r\n";
const section = Buffer.from(host + "X-A: \tone:two \t\r\nx-a: three\r\n\r\n");
const tail = Buffer.from([0, 255, 13, 10, 13, 10]);

function rejects(input, code, options) {
  const parser = new HeaderParser(options);
  assert.throws(() => parser.push(Buffer.from(input)),
    (error) => error instanceof HeaderError && error.code === code, input);
  assert.throws(() => parser.push(section), { code: "PARSER_CLOSED" });
}

test("every split preserves duplicates, whitespace rules and binary remainder", () => {
  for (let i = 0; i < section.length; i++) {
    const parser = new HeaderParser({ maxHeaderBytes: section.length, maxFields: 3 });
    assert.equal(parser.push(section.subarray(0, i)), null);
    const result = parser.push(Buffer.concat([section.subarray(i), tail]));
    assert.deepEqual(result.headers.get("host"), ["localhost:8080"]);
    assert.deepEqual(result.headers.get("x-a"), ["one:two", "three"]);
    assert.deepEqual(result.remainder, tail);
    parser.end();
    assert.throws(() => parser.push(tail), { code: "PARSER_CLOSED" });
  }
});

test("request-line output feeds the header parser without consuming the next request", () => {
  const next = "GET /next HTTP/1.1\r\n";
  const line = new RequestLineParser().push(Buffer.from(
    "GET / HTTP/1.1\r\nHOST: [::1]:80\r\nContent-Length: 0\r\n\r\n" + next
  ));
  const result = new HeaderParser().push(line.remainder);
  assert.deepEqual(result.headers.get("content-length"), ["0"]);
  assert.equal(result.remainder.toString(), next);
});

test("one-byte reads preserve empty values, opaque bytes and unusual names", () => {
  const parser = new HeaderParser();
  const input = Buffer.from("Host: 127.0.0.1\r\n__proto__:\r\nX: \xa0\xff\t\r\nTransfer-Encoding: Chunked\r\n\r\n", "latin1");
  for (const byte of input.subarray(0, -1)) assert.equal(parser.push(Buffer.of(byte)), null);
  const { headers } = parser.push(Buffer.of(10));
  assert.deepEqual(headers.get("__proto__"), [""]);
  assert.deepEqual(headers.get("x"), ["\xa0\xff"]);
  assert.deepEqual(headers.get("transfer-encoding"), ["Chunked"]);
});

test("requires exactly one valid Host", () => {
  rejects("\r\n", "MISSING_HOST");
  rejects(host + "HOST: other\r\n\r\n", "DUPLICATE_HOST");
  for (const value of ["", "a b", "a@b", "a/b", "a,b", "a:", "a:65536", "[:::]", "::1"]) {
    rejects("Host: " + value + "\r\n\r\n", "INVALID_HOST");
  }
});

test("rejects folding, invalid field names, control bytes and broken CRLF", () => {
  for (const line of [" X: y", "\tcontinued", "X : v", "X", ": v", "X(1): v"]) {
    rejects(host + line + "\r\n\r\n", "INVALID_FIELD_NAME");
  }
  for (const byte of ["\x00", "\x0b", "\x7f"]) rejects(host + "X:" + byte, "INVALID_BYTE");
  for (const ending of ["\n", "\rX"]) rejects(host + ending, "INVALID_LINE_ENDING");
});

test("rejects ambiguous or unsupported framing fields", () => {
  const length = "Content-Length: 5\r\n";
  const transfer = "Transfer-Encoding: chunked\r\n";
  for (const pair of [length + transfer, transfer + length, length + length, transfer + transfer]) {
    rejects(host + pair + "\r\n", "AMBIGUOUS_FRAMING");
  }
  for (const value of ["", "+3", "5, 5", "1e3"]) {
    rejects(host + "Content-Length: " + value + "\r\n\r\n", "INVALID_CONTENT_LENGTH");
  }
  rejects(host + "Transfer-Encoding: gzip\r\n\r\n", "UNSUPPORTED_TRANSFER_ENCODING");
});

test("limits include repeated lines and final CRLF", () => {
  rejects(section, "HEADERS_TOO_LARGE", { maxHeaderBytes: section.length - 1 });
  rejects(section, "TOO_MANY_FIELDS", { maxFields: 2 });
  assert.throws(() => new HeaderParser({ maxFields: 0 }), RangeError);
  assert.throws(() => new HeaderParser({ maxHeaderBytes: 1 }), RangeError);
});

test("EOF after a request line requires a complete header section", () => {
  for (let i = 0; i < section.length; i++) {
    const parser = new HeaderParser();
    parser.push(section.subarray(0, i));
    assert.throws(() => parser.end(), { code: "INCOMPLETE_HEADERS" });
  }
});
