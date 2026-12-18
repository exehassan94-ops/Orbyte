import assert from "node:assert/strict";
import { test } from "node:test";
import { rejects, splits } from "./parser.js";

test("9112 §5 and 9110 §5.3: ordered repeated fields, OWS and limits", () => {
  const fields = "Host: [::1]:80\r\nAccept:\ttext/html \t\r\naCCept: */*\r\n\r\n";
  const message = "GET / HTTP/1.1\r\n" + fields;
  splits(message, req => assert.deepEqual(req.headers.get("accept"), ["text/html", "*/*"]),
    { maxHeaderBytes: fields.length, maxFields: 3 });
  rejects(message, "HEADERS_TOO_LARGE", { maxHeaderBytes: fields.length - 1 });
  rejects(message, "TOO_MANY_FIELDS", { maxFields: 2 });
});

test("9112 §§3.2, 5: require one Host and reject obsolete folding", () => {
  const start = "GET / HTTP/1.1\r\n";
  rejects(start + "\r\n", "MISSING_HOST");
  rejects(start + "Host: local\r\nHOST: local\r\n\r\n", "DUPLICATE_HOST");
  for (const line of ["X : y", " folded", "\tcontinued"]) {
    rejects(start + "Host: local\r\n" + line + "\r\n\r\n", "INVALID_FIELD_NAME");
  }
});
