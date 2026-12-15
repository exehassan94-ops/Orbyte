import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { test } from "node:test";
import { promisify } from "node:util";
import { listenHttp } from "../../src/http/http-server.js";

const run = promisify(execFile);
const curl = process.platform === "win32" ? "curl.exe" : "curl";

test("curl verifies HTTP/1.1 responses and connection reuse", async (t) => {
  try {
    await run(curl, ["-q", "--version"]);
  } catch (error) {
    if (error.code === "ENOENT") return t.skip("curl is unavailable");
    throw error;
  }

  const server = await listenHttp({
    port: 0,
    logger: { info() {}, error() {} },
    onRequest(request, reply) {
      if (request.method === "POST") {
        return reply.json({ message: request.body.toString() }, { status: 201 });
      }
      reply.html("<h1>Orbyte</h1>");
    },
  });
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address.port + "/";
  async function fetchWire(...args) {
    const { stdout } = await run(curl, [
      "-q", "--noproxy", "*", "--http1.1", "--silent", "--show-error",
      "--max-time", "5", ...args, url,
    ], { windowsHide: true });
    return stdout.replaceAll("\r\n", "\n");
  }

  const repeated = await fetchWire("--write-out", "|%{http_code}|%{content_type}|%{num_connects}\n", url);
  const page = "<h1>Orbyte</h1>|200|text/html; charset=utf-8|";
  assert.equal(repeated, page + "1\n" + page + "0\n");

  const head = await fetchWire("--head");
  assert.match(head, /^HTTP\/1\.1 200 OK\n/);
  assert.match(head, /\nContent-Length: 15\n/);
  assert.ok(head.endsWith("\n\n"));

  const created = await fetchWire("--include", "--data-binary", "Orbyte");
  const [headers, body] = created.split("\n\n");
  assert.match(headers, /^HTTP\/1\.1 201 Created\n/);
  assert.match(headers, /\nContent-Type: application\/json\n/);
  assert.ok(headers.endsWith("Content-Length: " + Buffer.byteLength(body)));
  assert.deepEqual(JSON.parse(body), { message: "Orbyte" });

  const invalid = await fetchWire("--include", "--header", "Host:");
  assert.match(invalid, /^HTTP\/1\.1 400 Bad Request\n/);
  assert.match(invalid, /\nContent-Length: 0\nConnection: close\n\n$/);
});
