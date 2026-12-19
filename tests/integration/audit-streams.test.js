import assert from "node:assert/strict";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { createServer, createStaticHandler } from "orbyte-server";
import { listen, message } from "../conformance/wire.js";

const post = "POST / HTTP/1.1\r\nHost: local\r\n";

test("consecutive fixed and chunked uploads preserve binary boundaries and trailers", async t => {
  const { exchange } = await listen(t, app => app.post("/", async (req, res) => {
    const bytes = await buffer(req.stream);
    res.text(bytes.toString("hex") + (req.trailers?.get("x-end")?.[0] ?? ""));
  }).get("/", (_, res) => res.text("done")), { streamBodies: true });
  const fixed = post + "Content-Length: 4\r\n\r\n";
  const chunks = post + "Transfer-Encoding: chunked\r\n\r\n";
  const wire = Buffer.concat([
    Buffer.from(fixed), Buffer.from([0, 255, 13, 10]),
    Buffer.from(chunks + "2;tag=one\r\n"), Buffer.from([128, 0]),
    Buffer.from("\r\n0\r\nX-End: ok\r\n\r\n" + fixed + "POST" + message("GET /")),
  ]);
  const response = await exchange(wire);
  const replies = response.split("HTTP/1.1 200 ").slice(1);
  assert.deepEqual(replies.map(reply => reply.split("\r\n\r\n")[1]),
    ["00ff0d0a", "8000ok", "504f5354", "done"]);
});

test("concurrent shutdown cancels a pending streamed upload and releases its socket",
  { timeout: 8000 }, async t => {
    const started = Promise.withResolvers();
    const finished = Promise.withResolvers();
    const app = createServer({ port: 0, streamBodies: true, shutdownTimeoutMs: 100,
      handlerTimeoutMs: 0, requestTimeoutMs: 0, logger: { info() {}, error() {} } });
    app.post("/", async req => {
      try {
        for await (const part of req.stream) started.resolve(part.length);
      } finally {
        finished.resolve(req.signal.aborted);
      }
    });
    const server = await app.listen();
    t.after(() => app.close());
    const client = createConnection({ host: "127.0.0.1", port: server.address.port });
    t.after(() => client.destroy());
    client.write(post + "Content-Length: 42\r\n\r\nx");
    assert.equal(await started.promise, 1);
    await Promise.all([server.close(), app.close(), app.close()]);
    assert.equal(await finished.promise, true);
    assert.equal(server.activeConnections, 0);
  });

test("renamed static assets stay unavailable until an explicit inventory refresh", async t => {
  const root = await mkdtemp(join(tmpdir(), "orbyte-rename-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "original.txt"), "trusted");
  const serve = await createStaticHandler(root);
  const { exchange } = await listen(t, app => app.use(serve));
  await rename(join(root, "original.txt"), join(root, "new.txt"));
  for (const name of ["original", "new"]) {
    assert.match(await exchange(message("GET /" + name + ".txt")), /^HTTP\/1.1 404 /);
  }
  await serve.refresh();
  assert.match(await exchange(message("GET /new.txt")), /^HTTP\/1.1 200 .*trusted$/s);
});
