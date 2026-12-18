import assert from "node:assert/strict";
import { test } from "node:test";
import { rejects, splits } from "./parser.js";

test("9112 §3: absolute target, empty path, authority and exact line budget", () => {
  const line = "\r\nGET https://example.org:443?q=%20 HTTP/1.1\r\n";
  const message = line + "Host: local\r\n\r\n";
  splits(message, req => {
    assert.equal(req.path, "/");
    assert.equal(req.rawQuery, "q=%20");
    assert.deepEqual(req.headers.get("host"), ["example.org:443"]);
  }, { maxLineBytes: line.length - 2 });
  rejects(message, "LINE_TOO_LONG", { maxLineBytes: line.length - 3 });
});

test("9112 §3: strict single spaces and CRLF", () => {
  for (const gap of ["  ", "\t", "\v", "\f", "\xa0"]) {
    const code = gap === "  " ? "INVALID_REQUEST_LINE" : "INVALID_BYTE";
    rejects("GET" + gap + "/ HTTP/1.1\r\n", code);
    rejects("GET /" + gap + "HTTP/1.1\r\n", code);
  }
  rejects("GET / HTTP/1.1\r ", "INVALID_LINE_ENDING");
});
