import assert from "node:assert/strict";
import { test } from "node:test";
import { rejects, splits } from "./parser.js";
import { message } from "./wire.js";

const chunked = body => message("POST /", "Transfer-Encoding: Chunked\r\nX-Tag: first\r\n", body);

test("9112 §7.1: extensions, hexadecimal sizes and separate trailers", () => {
  const input = chunked('A ; note = "ok;here"\r\n0123456789\r\n00\r\nX-Tag: last\r\n\r\n');
  splits(input, req => {
    assert.equal(req.body.toString(), "0123456789");
    assert.deepEqual(req.headers.get("x-tag"), ["first"]);
    assert.deepEqual(req.trailers.get("x-tag"), ["last"]);
  }, { maxBodyBytes: 10 });
  rejects(input, "BODY_TOO_LARGE", { maxBodyBytes: 9 });
});

test("9112 §7.1: require delimiters, valid extensions and complete trailers", () => {
  for (const [body, code] of [
    ["1\r\nax", "INVALID_CHUNK_CRLF"], ["0;note=\"\r\n", "INVALID_CHUNK_EXTENSION"],
    ["0\r\nHost: local\r\n\r\n", "FORBIDDEN_TRAILER"], ["0\r\nX: y\r\n", "INCOMPLETE_BODY"],
    ["0\r\n" + "X: y\r\n".repeat(101) + "\r\n", "TOO_MANY_TRAILERS"],
  ]) rejects(chunked(body), code);
});
