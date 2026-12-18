import assert from "node:assert/strict";
import { RequestParser } from "../../src/http/parser/request-parser.js";

// Exercise every two-part split, including a split between CR and LF.
export function splits(message, verify, limits) {
  const bytes = Buffer.from(message, "latin1");
  for (let i = 0; i < bytes.length; i++) {
    const parser = new RequestParser(limits);
    assert.equal(parser.push(bytes.subarray(0, i)), null, "early completion at " + i);
    const { request, remainder } = parser.push(bytes.subarray(i));
    assert.equal(remainder.length, 0);
    verify(request);
  }
}

export function rejects(message, code, limits) {
  const bytes = Buffer.from(message, "latin1");
  for (const size of [1, bytes.length]) {
    const parser = new RequestParser(limits);
    assert.throws(() => {
      for (let i = 0; i < bytes.length; i += size) parser.push(bytes.subarray(i, i + size));
      parser.end();
    }, { name: "RequestParseError", code });
    assert.throws(() => parser.push(bytes), { code: "PARSER_CLOSED" });
  }
}
