import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { listen, message } from "../conformance/wire.js";

const persistent = "GET / HTTP/1.1\r\nHost: local\r\n\r\n";

test("chunked replies send the first bytes before completion and preserve pipeline order", async t => {
  const gate = Promise.withResolvers();
  async function* body() {
    yield "é";
    await gate.promise;
    yield Buffer.alloc(0);
    yield Uint8Array.of(65, 66);
  }
  const { connect } = await listen(t, app => {
    app.get("/", (_, res) => res.stream(body()));
    app.get("/next", (_, res) => res.text("last"));
  });
  const client = connect();
  client.write(persistent + message("GET /next"));
  let wire = "";
  try {
    for await (const part of client) {
      wire += part.toString("latin1");
      if (wire.includes("\r\n\r\n2\r\n\xc3\xa9\r\n")) gate.resolve();
    }
  } finally {
    gate.resolve();
  }
  const head = wire.split("\r\n\r\n")[0];
  assert.match(head, /^Transfer-Encoding: chunked$/im);
  assert.doesNotMatch(head, /^Content-Length:/im);
  assert.match(wire, /\r\n\r\n2\r\n\xc3\xa9\r\n2\r\nAB\r\n0\r\n\r\nHTTP\/1\.1 200 /);
  assert.ok(wire.endsWith("\r\n\r\nlast"));
});

test("fixed-length Readable preserves binary data, status and headers", async t => {
  const bytes = Buffer.from([0, 255, 13, 10, 0]);
  const { connect } = await listen(t, app => app.get("/", (_, res) => {
    res.setHeader("X-Trace", "test");
    res.stream(Readable.from([bytes.subarray(0, 2), bytes.subarray(2)]), {
      status: 201, headers: { "Content-Type": "application/octet-stream" }, length: bytes.length,
    });
  }));
  const client = connect();
  client.write(message("GET /"));
  const wire = await buffer(client);
  const boundary = wire.indexOf("\r\n\r\n");
  const head = wire.toString("ascii", 0, boundary);
  assert.match(head, /^HTTP\/1\.1 201 /);
  assert.match(head, /^X-Trace: test$/im);
  assert.match(head, /^Content-Type: application\/octet-stream$/im);
  assert.match(head, /^Content-Length: 5$/im);
  assert.doesNotMatch(head, /^Transfer-Encoding:/im);
  assert.deepEqual(wire.subarray(boundary + 4), bytes);
});

test("HEAD advertises known lengths without consuming a stream or sending chunk markers", async t => {
  let reads = 0;
  async function* body() {
    reads++;
    yield "hello";
  }
  const { exchange } = await listen(t, app => {
    app.get("/", (_, res) => res.stream(body()));
    app.get("/fixed", (_, res) => res.stream(body(), { length: 5 }));
  });
  for (const path of ["/", "/fixed"]) {
    const wire = await exchange(message("HEAD " + path));
    assert.match(wire, /^HTTP\/1\.1 200 /);
    assert.equal(wire.slice(wire.indexOf("\r\n\r\n")), "\r\n\r\n");
    if (path === "/fixed") assert.match(wire, /^Content-Length: 5$/im);
    else assert.doesNotMatch(wire, /^Content-Length:/im);
  }
  assert.equal(reads, 0);
});

test("unknown-length HTTP/1.0 replies use connection closure for framing", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.stream(Readable.from(["hello", " world"]));
  }));
  const wire = await exchange("GET / HTTP/1.0\r\n\r\n");
  assert.match(wire, /^HTTP\/1\.0 200 /);
  assert.doesNotMatch(wire, /^(Transfer-Encoding|Content-Length):/im);
  assert.match(wire, /^Connection: close$/im);
  assert.ok(wire.endsWith("\r\n\r\nhello world"));
});

test("empty streams use exactly one terminator or a zero byte length", async t => {
  const { exchange } = await listen(t, app => {
    app.get("/", (_, res) => res.stream(Readable.from([])));
    app.get("/fixed", (_, res) => res.stream(Readable.from([]), { length: 0 }));
  });
  const chunked = await exchange(message("GET /"));
  assert.match(chunked, /^Transfer-Encoding: chunked$/im);
  assert.equal(chunked.slice(chunked.indexOf("\r\n\r\n") + 4), "0\r\n\r\n");
  const fixed = await exchange(message("GET /fixed"));
  assert.match(fixed, /^Content-Length: 0$/im);
  assert.doesNotMatch(fixed, /^Transfer-Encoding:/im);
  assert.equal(fixed.slice(fixed.indexOf("\r\n\r\n") + 4), "");
});

test("a reset cancels a blocked producer and observes asynchronous cleanup errors",
  { timeout: 5000 }, async t => {
    const started = Promise.withResolvers();
    const returned = Promise.withResolvers();
    const { connect } = await listen(t, app => app.get("/", (req, res) => {
      res.stream({
        [Symbol.asyncIterator]() { return this; },
        next() {
          started.resolve(req.signal);
          return new Promise(() => {});
        },
        async return() {
          returned.resolve();
          throw new Error("cleanup failure");
        },
      });
    }), { writeTimeoutMs: 0 });
    const client = connect();
    client.write(persistent);
    const signal = await started.promise;
    client.resetAndDestroy();
    await returned.promise;
    assert.ok(signal.aborted);
  });

for (const cause of ["client reset", "write timeout"]) {
  test(cause + " cancels a signal-aware generator during a minute-long wait",
    { timeout: 5000 }, async t => {
      const started = Promise.withResolvers();
      const cleaned = Promise.withResolvers();
      let failure;
      async function* body(signal) {
        try {
          yield "ready";
          const work = delay(60_000, undefined, { signal, ref: false });
          started.resolve(signal);
          await work;
          yield "late";
        } catch (error) {
          failure = error;
          throw error;
        } finally {
          cleaned.resolve();
        }
      }
      const { connect } = await listen(t, app => {
        app.get("/", (req, res) => res.stream(body(req.signal)));
      }, { writeTimeoutMs: cause === "client reset" ? 0 : 500 });
      const client = connect();
      const wire = cause === "write timeout" ? buffer(client) : null;
      client.write(persistent);
      const signal = await started.promise;
      if (!wire) client.resetAndDestroy();
      await cleaned.promise;
      assert.ok(signal.aborted);
      assert.equal(failure?.name, "AbortError");
      assert.equal(failure.cause, signal.reason);
      if (wire) assert.match((await wire).toString(), /5\r\nready\r\n$/);
    });
}

test("disconnect cannot interrupt an await that ignores the request signal",
  { timeout: 5000 }, async t => {
    const started = Promise.withResolvers();
    const aborted = Promise.withResolvers();
    const release = Promise.withResolvers();
    const cleaned = Promise.withResolvers();
    const events = [];
    async function* body(signal) {
      try {
        yield "ready";
        signal.addEventListener("abort", () => aborted.resolve(), { once: true });
        started.resolve();
        await release.promise;
        events.push("work finished");
        yield "late";
        events.push("unexpected extra pull");
      } finally {
        events.push("cleanup");
        cleaned.resolve();
      }
    }
    const { connect, exchange } = await listen(t, app => {
      app.get("/", (req, res) => res.stream(body(req.signal)));
      app.get("/health", (_, res) => res.text("ok"));
    }, { writeTimeoutMs: 0 });
    const client = connect();
    client.write(persistent);
    try {
      await started.promise;
      client.resetAndDestroy();
      await aborted.promise;
      assert.match(await exchange(message("GET /health")), /\r\n\r\nok$/);
      assert.deepEqual(events, []);
    } finally {
      release.resolve();
    }
    await cleaned.promise;
    assert.deepEqual(events, ["work finished", "cleanup"]);
  });

test("HEAD and handler failures dispose prepared Readables without reading", async t => {
  const sources = [];
  let reads = 0;
  const { exchange } = await listen(t, app => app.get("/:mode", async (req, res) => {
    const source = new Readable({ read() { reads++; this.push(null); } });
    sources.push(source);
    res.stream(source);
    if (req.params.mode === "throw") throw new Error("failed handler");
    if (req.params.mode === "error") {
      source.destroy(new Error("early source failure"));
      await new Promise(resolve => source.once("close", resolve));
    }
  }));
  assert.match(await exchange(message("HEAD /head")), /^HTTP\/1\.1 200 /);
  for (const path of ["/throw", "/error"]) {
    assert.match(await exchange(message("GET " + path)), /^HTTP\/1\.1 500 /);
  }
  assert.equal(reads, 0);
  assert.ok(sources.every(source => source.destroyed));
});

test("forced shutdown interrupts a stuck producer even with write timeouts disabled",
  { timeout: 5000 }, async t => {
    const started = Promise.withResolvers();
    const { createServer } = await import("orbyte-server");
    const { createConnection } = await import("node:net");
    const app = createServer({ port: 0, shutdownTimeoutMs: 100, writeTimeoutMs: 0,
      logger: { info() {}, error() {} } });
    app.get("/", (req, res) => {
      async function* stuck() {
        started.resolve(req.signal);
        await new Promise(() => {});
      }
      res.stream(stuck());
    });
    const server = await app.listen();
    t.after(() => app.close());
    const client = createConnection({ host: "127.0.0.1", port: server.address.port });
    t.after(() => client.destroy());
    client.write(persistent);
    const signal = await started.promise;
    await app.close();
    assert.equal(signal.aborted, true);
    assert.equal(server.activeConnections, 0);
  });

test("concurrent slow readers receive bounded chunks intact without blocking other requests",
  { timeout: 15000 }, async t => {
    const chunk = Buffer.alloc(65536, 97);
    const count = 128;
    const { connect, exchange } = await listen(t, app => {
      app.get("/", (_, res) => {
        async function* data() {
          for (let i = 0; i < count; i++) yield chunk;
        }
        res.stream(data(), { length: count * chunk.length });
      });
      app.get("/health", (_, res) => res.text("ok"));
    });
    const sockets = Array.from({ length: 3 }, () => connect());
    for (const socket of sockets) {
      socket.pause();
      socket.write(message("GET /"));
    }
    assert.ok((await exchange(message("GET /health"))).endsWith("\r\n\r\nok"));
    await Promise.all(sockets.map(async socket => {
      const wire = await buffer(socket);
      const body = wire.subarray(wire.indexOf("\r\n\r\n") + 4);
      assert.equal(body.length, count * chunk.length);
      for (let i = 0; i < body.length; i += chunk.length) {
        assert.ok(body.subarray(i, i + chunk.length).equals(chunk));
      }
    }));
  });

test("invalid stream settings fail before commit and allow recovery", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    const source = Readable.from([]);
    assert.throws(() => res.stream({}), TypeError);
    assert.throws(() => res.stream(source, { status: 204 }), RangeError);
    assert.throws(() => res.stream(source, { headers: { "Content-Length": "5" } }), TypeError);
    assert.throws(() => res.stream(source, { length: -1 }), RangeError);
    res.status(201).stream(source);
    assert.throws(() => res.text("duplicate"));
  }));
  assert.match(await exchange(message("GET /")), /^HTTP\/1\.1 201 .*0\r\n\r\n$/s);
});

test("stream failures close the pipeline without a replacement reply", async t => {
  let dispatched = 0;
  const { exchange } = await listen(t, app => {
    app.get("/:mode", (req, res) => {
      const mode = req.params.mode;
      async function* source() {
        yield "a";
        if (mode === "throw") throw new Error("private");
        if (mode === "bad") yield 123;
        if (mode === "long") yield "overflow";
      }
      res.stream(source(), { length: mode === "long" ? 2 : mode === "short" ? 3 : undefined });
    });
    app.get("/next", (_, res) => { dispatched++; res.text("next"); });
  });
  for (const mode of ["throw", "bad", "long", "short"]) {
    const wire = await exchange(persistent.replace("GET / ", "GET /" + mode + " ") + message("GET /next"));
    assert.match(wire, /^HTTP\/1\.1 200 /);
    assert.equal(wire.split("HTTP/1.1").length, 2);
    assert.doesNotMatch(wire, /private|overflow|next|0\r\n\r\n$/);
    assert.ok(wire.endsWith("a") || wire.endsWith("1\r\na\r\n"));
  }
  assert.equal(dispatched, 0);
});

test("stalled or empty producers time out and release their iterators", { timeout: 5000 }, async t => {
  const events = [];
  let returned = 0;
  const { exchange } = await listen(t, app => app.get("/:mode", (req, res) => {
    res.stream({
      [Symbol.asyncIterator]() { return this; },
      async next() {
        if (req.params.mode === "stall") return new Promise(() => {});
        return { value: "", done: false };
      },
      async return() { returned++; return { done: true }; },
    });
  }), { writeTimeoutMs: 100, onEvent: event => events.push(event) });
  for (const path of ["/stall", "/empty"]) {
    const wire = await exchange(message("GET " + path));
    assert.match(wire, /^HTTP\/1\.1 200 /);
    assert.equal(wire.split("\r\n\r\n")[1], "");
  }
  assert.equal(returned, 2);
  assert.equal(events.filter(e => e.type === "timeout" && e.phase === "write").length, 2);
});
