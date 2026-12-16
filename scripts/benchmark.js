import { fork, spawn } from "node:child_process";
import { once } from "node:events";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const concurrency = 16;
const request = "GET / HTTP/1.1\r\nHost: localhost\r\n\r\n";

async function serve(engine) {
  let server;
  if (engine === "Orbyte") {
    const { createServer } = await import("orbyte-server");
    const app = createServer({ host, logger: { info() {}, error: console.error } });
    app.get("/", (_, res) => res.text("hello"));
    server = await app.listen(0);
    process.send(server.address.port);
  } else {
    // Independent reference process only. No Orbyte modules run in this branch.
    const { createServer } = await import("node:http");
    server = createServer((_, res) => {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("hello");
    });
    server.listen(0, host);
    await once(server, "listening");
    process.send(server.address().port);
  }
  process.once("disconnect", () => server.close());
}

async function client(port, count, samples) {
  const socket = createConnection({ host, port });
  socket.setTimeout(5000, () => socket.destroy(new Error("Client timeout")));
  try {
    await once(socket, "connect");
    let pending = "";
    let started = performance.now();
    socket.write(request);
    for await (const bytes of socket) {
      pending += bytes.toString("latin1");
      const split = pending.indexOf("\r\n\r\n");
      if (split === -1 || pending.length < split + 9) continue;
      if (!pending.startsWith("HTTP/1.1 200 ") || !/\r\nContent-Length: 5\r\n/i.test(pending)
          || pending.slice(split + 4) !== "hello") throw new Error("Unexpected response");
      samples.push(performance.now() - started);
      if (--count === 0) return;
      pending = "";
      started = performance.now();
      socket.write(request);
    }
    throw new Error("Premature close");
  } finally {
    socket.destroy();
  }
}

async function run(engine) {
  const python = engine === "Python HTTP";
  const child = python
    ? spawn(process.platform === "win32" ? "python" : "python3",
      ["-I", fileURLToPath(new URL("benchmark-python.py", import.meta.url))],
      { stdio: ["ignore", "pipe", "inherit"], windowsHide: true })
    : fork(new URL(import.meta.url), [engine]);
  try {
    const port = await Promise.race([
      python ? once(createInterface({ input: child.stdout }), "line").then(([line]) => Number(line))
        : once(child, "message").then(([value]) => value),
      once(child, "exit").then(() => { throw new Error("Server exited during startup"); }),
    ]);
    const batch = (count, samples) => Promise.all(
      Array.from({ length: concurrency }, () => client(port, count, samples))
    );
    await batch(125, []);
    const samples = [];
    const start = performance.now();
    await batch(625, samples);
    const elapsed = performance.now() - start;
    samples.sort((a, b) => a - b);
    return {
      engine, requests: samples.length,
      "requests/s": Math.round(samples.length * 1000 / elapsed),
      "p95 ms": samples[Math.ceil(samples.length * 0.95) - 1].toFixed(3),
    };
  } finally {
    if (python) child.kill();
    else if (child.connected) child.disconnect();
  }
}

if (process.send) {
  await serve(process.argv[2]);
} else {
  console.log(process.version, process.platform, process.arch, concurrency, "keep-alive clients");
  const results = [await run("Orbyte"), await run("Node HTTP")];
  if (process.argv.includes("--python")) results.push(await run("Python HTTP"));
  console.table(results);
}
