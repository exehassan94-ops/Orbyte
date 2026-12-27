import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { connect } from "node:tls";
import { promisify } from "node:util";
import { createServer } from "orbyte-server";

const logger = { info() {}, error() {} };

test("invalid TLS settings fail before listening without revealing file paths", async () => {
  for (const tls of [null, false, {}, { certFile: "missing", keyFile: "private-path" }]) {
    await assert.rejects(createServer({ port: 0, tls, logger }).listen(), (error) => {
      assert.match(error.message, /TLS/);
      assert.doesNotMatch(error.message, /private-path/);
      return true;
    });
  }
});

test("HTTPS over the Orbyte HTTP engine", { timeout: 20000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbyte-tls-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const certFile = join(dir, "cert.pem");
  const keyFile = join(dir, "key.pem");
  const gitSSL = join(process.env.ProgramFiles ?? "", "Git", "usr", "bin", "openssl.exe");
  const openssl = process.platform === "win32" && existsSync(gitSSL) ? gitSSL : "openssl";
  await promisify(execFile)(openssl, [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
    "-out", certFile, "-keyout", keyFile,
  ]);
  const tls = { certFile, keyFile };
  await assert.rejects(createServer({ tls: { ...tls, certFile: join(dir, "absent.pem") } }).listen(),
    { message: "Cannot read TLS certificate or private key", code: "TLS_READ_FAILED" });
  await assert.rejects(createServer({ tls: { ...tls, keyFile: certFile } }).listen(), /Invalid TLS/);
  await assert.rejects(createServer({ tls: { ...tls, handshakeTimeoutMs: 0 } }).listen(), /timeout/);

  await t.test("a pending TLS handshake occupies a per-IP slot", async t => {
    const limited = await createServer({ tls, logger, port: 0, shutdownTimeoutMs: 100, maxConnectionsPerIp: 1 }).listen();
    t.after(() => limited.close());
    const address = { host: "127.0.0.1", port: limited.address.port };
    const held = createConnection(address);
    t.after(() => held.destroy());
    await once(held, "connect");
    const extra = createConnection(address);
    t.after(() => extra.destroy());
    assert.equal((await buffer(extra)).length, 0);
    assert.equal(limited.activeConnections, 1);
    held.destroy();
  });

  let calls = 0;
  const app = createServer({
    port: 0, logger, shutdownTimeoutMs: 50,
    tls: { ...tls, handshakeTimeoutMs: 1000 },
  });
  app.get("/", (_, res) => {
    calls++;
    res.text("encrypted");
  });
  const server = await app.listen();
  t.after(() => app.close());
  const address = { host: "127.0.0.1", port: server.address.port };
  const options = { ...address, servername: "localhost", ca: await readFile(certFile),
    ALPNProtocols: ["http/1.1"] };

  await t.test("trusted TLS 1.3 client receives HTTP/1.1", async () => {
    const socket = connect(options);
    await once(socket, "secureConnect");
    assert.equal(socket.authorized, true);
    assert.equal(socket.getProtocol(), "TLSv1.3");
    assert.equal(socket.alpnProtocol, "http/1.1");
    socket.write("GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    assert.match((await buffer(socket)).toString(), /^HTTP\/1\.1 200 [\s\S]*\r\n\r\nencrypted$/);
  });

  const handshakes = 24;
  await t.test("concurrent trusted handshakes complete independent requests", async () => {
    await Promise.all(Array.from({ length: handshakes }, async () => {
      const socket = connect(options);
      try {
        await once(socket, "secureConnect");
        assert.ok(socket.authorized);
        socket.write("GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
        assert.match((await buffer(socket)).toString(), /^HTTP\/1\.1 200 [\s\S]*\r\n\r\nencrypted$/);
      } finally {
        socket.destroy();
      }
    }));
  });

  await t.test("an unsupported ALPN offer fails without dispatch or retained sockets", async () => {
    const previous = calls;
    await Promise.all(Array.from({ length: 6 }, async () => {
      const socket = connect({ ...options, ALPNProtocols: ["h2"] });
      try {
        await assert.rejects(once(socket, "secureConnect"), /application protocol/i);
      } finally {
        socket.destroy();
      }
    }));
    for (let i = 0; server.activeConnections && i < 100; i++) await delay(10);
    assert.equal(server.activeConnections, 0);
    assert.equal(calls, previous);
  });

  await t.test("mixed ALPN offers select HTTP/1.1 and a TLS 1.3 cipher", async () => {
    const socket = connect({ ...options, ALPNProtocols: ["h2", "http/1.1"] });
    try {
      await once(socket, "secureConnect");
      assert.equal(socket.alpnProtocol, "http/1.1");
      assert.equal(socket.getCipher().version, "TLSv1.3");
      assert.equal(socket.authorized, true);
    } finally {
      socket.destroy();
    }
  });

  await t.test("untrusted certificates, wrong names and legacy protocols fail", async () => {
    for (const override of [{ ca: [] }, { servername: "wrong.invalid" }, { maxVersion: "TLSv1.2" }]) {
      const socket = connect({ ...options, ...override });
      try {
        await assert.rejects(once(socket, "secureConnect"));
      } finally {
        socket.destroy();
      }
    }
  });

  await t.test("plaintext cannot reach a TLS route", async () => {
    const socket = createConnection(address);
    socket.write("GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    assert.doesNotMatch((await buffer(socket)).toString(), /HTTP\/1\.1/);
  });

  await t.test("stalled handshakes expire", { timeout: 4000 }, async () => {
    const socket = createConnection(address);
    await once(socket, "close");
  });

  await t.test("shutdown bounds pending handshakes", { timeout: 800 }, async () => {
    const socket = createConnection(address);
    await once(socket, "connect");
    for (let i = 0; !server.activeConnections && i < 30; i++) await delay(10);
    assert.equal(server.activeConnections, 1);
    await app.close();
    assert.equal(server.activeConnections, 0);
    socket.destroy();
  });
  assert.equal(calls, 1 + handshakes);
});
