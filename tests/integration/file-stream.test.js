import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { listenHttp } from "../../src/http/http-server.js";
import { streamFile } from "../../src/static/file-stream.js";
import { createStaticHandler } from "../../src/static/static-server.js";

const get = "GET /asset HTTP/1.1\r\nHost: local\r\n\r\n";

for (const mode of ["overwrite", "truncate", "range", "stable range"]) {
  test("static blocks after validation: " + mode, async t => {
    const root = await mkdtemp(join(tmpdir(), "orbyte-block-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const path = join(root, "asset");
    const data = Buffer.alloc(65543, 65);
    await writeFile(path, data);
    const serve = await createStaticHandler(root);
    const headers = new Map();
    if (mode.includes("range")) headers.set("range", ["bytes=65534-65538"]);
    let transfer;
    await serve({ method: "GET", path: "/asset", headers }, {
      status(code) { assert.equal(code, 206); },
      file(file, length, fields, start) {
        transfer = { file, length, start };
      },
    });
    const { file, length, start } = transfer;
    const sent = [];
    try {
      const done = streamFile(file, length, async chunk => {
        sent.push(Buffer.from(chunk));
        if (sent.length === 1 && mode !== "stable range") {
          await writeFile(path, mode === "truncate" ? data.subarray(0, 65537) : Buffer.alloc(data.length, 66));
          await serve.refresh();
        }
      }, start);
      if (mode === "stable range") {
        await done;
        assert.deepEqual(Buffer.concat(sent), data.subarray(65534, 65539));
      } else {
        await assert.rejects(done, /Static file (changed|ended)/);
        assert.deepEqual(Buffer.concat(sent), data.subarray(start ?? 0, 65536));
      }
    } finally {
      await file.close();
    }
  });
}
const last = "GET /asset HTTP/1.1\r\nHost: local\r\nConnection: close\r\n\r\n";

async function connect(t, onRequest) {
  const server = await listenHttp({
    port: 0, onRequest, shutdownTimeoutMs: 200,
    logger: { info() {}, error() {} },
  });
  t.after(() => server.close());
  const client = createConnection({ host: "127.0.0.1", port: server.address.port });
  t.after(() => client.destroy());
  client.setTimeout(8000, () => client.destroy(new Error("Stream timeout")));
  await once(client, "connect");
  return client;
}

test("bounded reads wait for writes and stop at the declared byte count", async () => {
  const reads = [];
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  const file = {
    async read(bytes, start, count, position) {
      reads.push([bytes.length, count, position]);
      return { bytesRead: count };
    },
  };
  const done = streamFile(file, 65539, async () => {
    started.resolve();
    await gate.promise;
  });
  await started.promise;
  assert.deepEqual(reads, [[65536, 65536, 0]]);
  gate.resolve();
  await done;
  assert.deepEqual(reads[1], [65536, 3, 65536]);
});

test("slow client receives a large file in order before the next reply", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "orbyte-stream-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = Buffer.alloc(9 * 1024 * 1024 + 17);
  for (let i = 0; i < data.length; i++) data[i] = i % 251;
  await writeFile(join(root, "asset"), data);
  const serve = await createStaticHandler(root, { maxFileBytes: data.length });
  const client = await connect(t, (request, reply) =>
    request.close ? reply.empty() : serve(request, reply));
  client.write(get + last);
  await delay(40);
  const wire = await buffer(client);
  const start = wire.indexOf("\r\n\r\n") + 4;
  assert.ok(wire.toString("ascii", 0, start).includes("Content-Length: " + data.length + "\r\n"));
  assert.ok(wire.subarray(start, start + data.length).equals(data));
  assert.match(wire.toString("ascii", start + data.length), /^HTTP\/1\.1 204 No Content/);
});

test("HEAD and empty GET release handles without a content read", async (t) => {
  let reads = 0;
  let closes = 0;
  const client = await connect(t, (request, reply) => {
    reply.status(201).file({
      read() { reads++; throw new Error("Unexpected read"); },
      async close() { closes++; },
    }, request.method === "HEAD" ? 9000000 : 0);
  });
  client.write(get.replace("GET", "HEAD") + last);
  const wire = (await buffer(client)).toString();
  assert.match(wire, /^HTTP\/1\.1 201/);
  assert.match(wire, /Content-Length: 9000000\r\n\r\nHTTP\/1\.1 201/);
  assert.match(wire, /Content-Length: 0\r\nConnection: close\r\n\r\n$/);
  assert.equal(reads, 0);
  assert.equal(closes, 2);
});

test("premature EOF closes the stream without appending a second reply", async (t) => {
  let closed = false;
  const client = await connect(t, (_, reply) => reply.file({
    async read() { return { bytesRead: 0 }; },
    async close() { closed = true; },
  }, 5));
  client.write(get + last);
  const wire = (await buffer(client)).toString();
  assert.match(wire, /Content-Length: 5\r\n\r\n$/);
  assert.equal(closed, true);
});

test("client reset during a transfer releases the file", { timeout: 8000 }, async (t) => {
  const closed = Promise.withResolvers();
  let sent = 0;
  const client = await connect(t, (_, reply) => reply.file({
    async read(bytes) {
      sent += bytes.length;
      return { bytesRead: bytes.length };
    },
    async close() { closed.resolve(); },
  }, 64 * 1024 * 1024));
  client.write(get);
  await once(client, "data");
  client.resetAndDestroy();
  await closed.promise;
  assert.ok(sent < 64 * 1024 * 1024);
});

test("a handler that throws after registering a file still releases it", async (t) => {
  let closes = 0;
  const client = await connect(t, (_, reply) => {
    reply.file({ async close() { closes++; } }, 1);
    throw new Error("Handler failed");
  });
  client.write(last);
  assert.match((await buffer(client)).toString(), /^HTTP\/1\.1 500 /);
  assert.equal(closes, 1);
});
