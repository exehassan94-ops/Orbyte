import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "./wire.js";

test("9110 §10.1.1: exactly one interim response before a delayed upload", async t => {
  const { connect } = await listen(t, app => app.post("/", (req, res) => res.text(req.body.toString())));
  const socket = connect();
  socket.write(message("POST /", "Expect: 100-Continue\r\nContent-Length: 2\r\n"));
  let wire = "";
  let sent = false;
  for await (const data of socket) {
    wire += data.toString();
    if (!sent && wire.includes("\r\n\r\n")) {
      assert.equal(wire, "HTTP/1.1 100 Continue\r\n\r\n");
      sent = true;
      socket.write("ok");
    }
  }
  assert.match(wire, /^HTTP\/1\.1 100 Continue\r\n\r\nHTTP\/1\.1 200 .*\r\n\r\nok$/s);
});

test("9110 §10.1.1: omit interim responses for legacy, rejected or empty requests", async t => {
  const { exchange } = await listen(t, app => app.post("/", (_, res) => res.empty()),
    { limits: { maxBodyBytes: 2 } });
  const expect = "Expect: 100-continue\r\n";
  for (const [input, status] of [
    ["POST / HTTP/1.0\r\n" + expect + "Content-Length: 1\r\n\r\nx", 204],
    [message("POST /", expect + "Content-Length: 0\r\n"), 204],
    [message("POST /", expect + "Content-Length: 3\r\n"), 413],
    [message("POST /", "Expect: other\r\n"), 417],
  ]) {
    const wire = await exchange(input);
    assert.equal(Number(wire.split(" ")[1]), status);
    assert.doesNotMatch(wire, /100 Continue/);
  }
});
