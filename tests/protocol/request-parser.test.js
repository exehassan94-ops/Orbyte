import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestParser, RequestParseError } from "../../src/http/parser/request-parser.js";

const head = "POST /a%2Fb?id=1&id=2&name=A+B HTTP/1.1\r\nHost: localhost\r\n";
const fixed = head + "Content-Length: 4\r\n\r\n🌍";
const chunked = head + "Transfer-Encoding: chunked\r\n\r\n4\r\n🌍\r\n0\r\nX-End: yes\r\n\r\n";
const next = Buffer.from("GET /??key=%2B HTTP/1.1\r\nHost: localhost\r\n\r\n");

test("all split positions across both body formats preserve the following request", () => {
  for (const message of [fixed, chunked]) {
    const bytes = Buffer.from(message);
    for (let i = 0; i < bytes.length; i++) {
      const parser = new RequestParser();
      assert.equal(parser.push(bytes.subarray(0, i)), null);
      const { request, remainder } = parser.push(Buffer.concat([bytes.subarray(i), next]));
      assert.equal(request.path, "/a%2Fb");
      assert.equal(request.rawQuery, "id=1&id=2&name=A+B");
      assert.deepEqual(request.query.getAll("id"), ["1", "2"]);
      assert.equal(request.query.get("name"), "A B");
      assert.deepEqual(request.headers.get("host"), ["localhost"]);
      assert.deepEqual(request.body, Buffer.from("🌍"));
      assert.deepEqual(request.trailers.get("x-end"), message === chunked ? ["yes"] : undefined);
      const second = parser.push(remainder);
      assert.equal(second.request.query.get("?key"), "+");
      assert.equal(second.request.body.length, 0);
      assert.equal(second.remainder.length, 0);
      parser.end();
    }
  }
});

test("EOF is clean between requests and fails inside every stage", () => {
  new RequestParser().end();
  for (const [input, code] of [
    ["GET", "INCOMPLETE_REQUEST_LINE"],
    [head, "INCOMPLETE_HEADERS"],
    [head + "Content-Length: 2\r\n\r\na", "INCOMPLETE_BODY"],
    [head + "Transfer-Encoding: chunked\r\n\r\n0\r\n", "INCOMPLETE_BODY"],
  ]) {
    const parser = new RequestParser();
    assert.equal(parser.push(Buffer.from(input)), null);
    assert.throws(() => parser.end(), { name: "RequestParseError", code });
    assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
  }
});

test("limits and malformed framing terminate parsing without resynchronizing", () => {
  for (const [input, limits, code] of [
    [fixed, { maxLineBytes: 8 }, "LINE_TOO_LONG"],
    [fixed, { maxFields: 1 }, "TOO_MANY_FIELDS"],
    [fixed, { maxHeaderBytes: 10 }, "HEADERS_TOO_LARGE"],
    [chunked, { maxBodyBytes: 3 }, "BODY_TOO_LARGE"],
    [head + "Connection: bad token\r\n\r\n", {}, "INVALID_CONNECTION"],
    [head + "Content-Length: 1\r\nTransfer-Encoding: chunked\r\n\r\n", {}, "AMBIGUOUS_FRAMING"],
  ]) {
    const parser = new RequestParser(limits);
    assert.throws(() => parser.push(Buffer.concat([Buffer.from(input), next])),
      (error) => error instanceof RequestParseError && error.code === code && error.cause.code === code);
    assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
  }
});

test("close in any Connection line takes precedence after completing the body", () => {
  const parser = new RequestParser();
  const input = fixed.replace("Host:", "Connection: keep-alive\r\nConnection: x, CLOSE\r\nHost:");
  const { request } = parser.push(Buffer.from(input));
  assert.equal(request.close, true);
  assert.equal(request.body.toString(), "🌍");
  assert.throws(() => parser.push(next), { code: "PARSER_CLOSED" });
});
