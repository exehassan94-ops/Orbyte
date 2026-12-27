import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveConfig } from "../../src/core/config.js";
import { createServer } from "orbyte-server";

test("typos and invalid option containers cannot silently select defaults", async () => {
  for (const options of [false, [], 1, { host: null }, { host: " localhost" },
    { maxConnection: 2 }, { limits: { maxBodyByte: 0 } }, { limits: new Map() },
    { logger: { info() {} } }, { onRequest() {} }, { logConnections: "false" }, { streamBodies: "false" }]) {
    assert.throws(() => createServer(options), TypeError);
  }
  assert.throws(() => createServer({ env: { ORBYTE_PORT: 80 } }), RangeError);
  const tls = { certFile: "a", keyFile: "b", handshakeTimoutMs: 1 };
  await assert.rejects(createServer({ tls }).listen(), /unsupported TLS/);
  assert.equal(resolveConfig({ env: { OTHER: "ignored" }, port: "0" }).port, 0);
});

test("every timeout rejects fractional and overflowing values but permits zero", () => {
  for (const key of ["idleTimeoutMs", "headerTimeoutMs", "bodyTimeoutMs", "requestTimeoutMs", "writeTimeoutMs", "shutdownTimeoutMs", "handlerTimeoutMs"]) {
    for (const value of [-1, 1.5, 2 ** 31, Infinity, NaN, "5"]) {
      assert.throws(() => resolveConfig({ [key]: value }), RangeError);
    }
    assert.equal(resolveConfig({ [key]: 0 })[key], 0);
  }
});

test("defaults, explicit options and environment values have predictable precedence", () => {
  const env = { ORBYTE_PORT: "9000", ORBYTE_MAX_FIELDS: "12", ORBYTE_MAX_BODY_BYTES: "10" };
  const config = resolveConfig({ env, port: 0, limits: { maxBodyBytes: 0 } });
  assert.equal(config.port, 0);
  assert.equal(config.limits.maxFields, 12);
  assert.equal(config.limits.maxBodyBytes, 0);
  assert.equal(config.host, "127.0.0.1");
  assert.equal(resolveConfig({ env }).port, 9000);
  assert.equal(resolveConfig().port, 8080);
  assert.equal(config.writeTimeoutMs, 30000);
  assert.equal(config.maxRequestsPerConnection, 0);
  const tuned = resolveConfig({ env: {
    ORBYTE_MAX_REQUESTS_PER_CONNECTION: "12", ORBYTE_WRITE_TIMEOUT_MS: "0",
  } });
  assert.equal(tuned.maxRequestsPerConnection, 12);
  assert.equal(tuned.writeTimeoutMs, 0);
  assert.equal("env" in config, false);
});

test("only ports accept unsigned decimal strings as explicit options", () => {
  for (const port of ["0", "003000", "8080", "65535"]) {
    assert.equal(resolveConfig({ port, env: { ORBYTE_PORT: "9000" } }).port, Number(port));
  }
  for (const port of ["", " ", " 80", "80 ", "80\n", "-1", "+80", "1.5", "1e3", "0x50",
    "3000abc", "65536", "9".repeat(400), null, false, ["80"]]) {
    assert.throws(() => resolveConfig({ port }), RangeError);
  }
  assert.throws(() => resolveConfig({ maxConnections: "10" }), RangeError);
});

test("invalid limits fail before opening a socket", () => {
  for (const options of [
    { env: { ORBYTE_PORT: "80abc" } }, { port: 65536 }, { maxConnections: 0 },
    { limits: { maxBodyBytes: -1 } }, { idleTimeoutMs: -1 }, { requestTimeoutMs: 2 ** 31 },
    { maxConnectionsPerIp: -1 }, { maxRequestsPerConnection: -1 }, { writeTimeoutMs: 2 ** 31 },
  ]) assert.throws(() => resolveConfig(options), RangeError);
});

test("process environment is opt-in and copied at configuration time", () => {
  const previous = process.env.ORBYTE_PORT;
  try {
    process.env.ORBYTE_PORT = "9123";
    const config = resolveConfig({ env: true });
    process.env.ORBYTE_PORT = "9124";
    assert.equal(config.port, 9123);
    assert.equal(resolveConfig().port, 8080);
  } finally {
    if (previous === undefined) delete process.env.ORBYTE_PORT;
    else process.env.ORBYTE_PORT = previous;
  }
});
