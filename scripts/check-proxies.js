import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createListener } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "orbyte-server";

const host = "127.0.0.1";
const app = createServer({ host, port: 0, logger: { info() {}, error: console.error } });
app.get("/items/:id", (req, res) => res.json({
  id: req.params.id, tags: req.query.getAll("tag"), version: req.version,
  proxy: req.headers.get("x-test-proxy")?.[0] ?? "direct",
}));
app.get("/hello", (_, res) => res.text("Orbyte"));
app.post("/upload", (req, res) => res.status(201).text(req.body.toString()));
app.get("/download", (_, res) => res.stream((async function* () {
  yield "start";
  yield Buffer.alloc(70000, 65);
  yield "end";
})()));

async function verify(port, proxy) {
  const request = (path, options) => fetch(`http://${host}:${port}${path}`, {
    signal: AbortSignal.timeout(5000), redirect: "error", ...options,
  });
  const item = await request("/items/7?tag=a%20b&tag=c");
  assert.equal(item.status, 200);
  assert.deepEqual(await item.json(), { id: "7", tags: ["a b", "c"], version: "1.1", proxy });
  const head = await request("/hello", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "6");
  assert.equal(await head.text(), "");
  const parts = ["Orbyte ", "café"];
  for (const body of [parts.join(""), (async function* () { yield* parts; })()]) {
    const upload = await request("/upload", { method: "POST", body, duplex: "half" });
    assert.equal(upload.status, 201);
    assert.equal(await upload.text(), parts.join(""));
  }
  const download = await request("/download");
  assert.equal(download.status, 200);
  assert.equal(await download.text(), "start" + "A".repeat(70000) + "end");
  const missing = await request("/missing");
  assert.equal(missing.status, 404);
  await missing.arrayBuffer();
  console.log(`${proxy}: GET, HEAD, fixed and chunked uploads, streamed download and 404 passed`);
}

async function freePort() {
  const socket = createListener();
  socket.listen(0, host);
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function runProxy(name, args, config) {
  const port = await freePort();
  const cwd = await mkdtemp(join(tmpdir(), "orbyte-proxy-"));
  try {
    await writeFile(join(cwd, "proxy.conf"), config(port));
    const child = spawn(name, args, { cwd, stdio: "inherit" });
    const closed = new Promise(resolve => child.once("close", resolve));
    try {
      await once(child, "spawn");
      for (let attempt = 0; attempt < 50; attempt++) {
        assert.equal(child.exitCode, null, name + " exited during startup");
        try {
          const response = await fetch(`http://${host}:${port}/hello`, { signal: AbortSignal.timeout(1000) });
          assert.equal(await response.text(), "Orbyte");
          break;
        } catch (error) {
          if (attempt === 49 || error.cause?.code !== "ECONNREFUSED") throw error;
          await delay(100);
        }
      }
      await verify(port, name);
    } finally {
      child.kill();
      await closed;
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

const { address } = await app.listen();
const upstream = host + ":" + address.port;
try {
  await verify(address.port, "direct");
  if (!process.argv.includes("--direct")) {
    await runProxy("nginx", ["-p", "./", "-e", "stderr", "-c", "proxy.conf"], port => `
daemon off;
master_process off;
pid nginx.pid;
error_log stderr;
events {}
http {
  access_log off;
  client_body_temp_path body;
  proxy_temp_path proxy;
  fastcgi_temp_path fastcgi;
  uwsgi_temp_path uwsgi;
  scgi_temp_path scgi;
  server {
    listen ${host}:${port};
    location / {
      proxy_http_version 1.1;
      proxy_request_buffering off;
      proxy_set_header X-Test-Proxy nginx;
      proxy_pass http://${upstream};
    }
  }
}
`);
    await runProxy("haproxy", ["-db", "-f", "proxy.conf"], port => `
defaults
  mode http
  timeout connect 2s
  timeout client 5s
  timeout server 5s
listen orbyte
  bind ${host}:${port}
  http-request set-header X-Test-Proxy haproxy
  server origin ${upstream}
`);
  }
} finally {
  await app.close();
}
