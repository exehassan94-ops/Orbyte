import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const npm = process.env.npm_execpath;
if (!npm) throw new Error("Run npm run test:package from the repository root");

const cwd = await mkdtemp(join(tmpdir(), "orbyte-consumer-"));
try {
  const { stdout } = await run(process.execPath, [
    npm, "pack", "--json", "--ignore-scripts", "--pack-destination", cwd,
  ]);
  const [archive] = JSON.parse(stdout);
  assert.equal(archive.name, "orbyte-server");
  const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
  assert.equal(archive.version, lock.version);
  assert.equal(archive.version, lock.packages[""].version);
  for (const { path } of archive.files) {
    assert.match(path, /^(?:src\/[a-z0-9/-]+\.js|src\/index\.d\.ts|package\.json|README\.md|LICENSE(?:\.md)?)$/);
  }
  for (const path of ["package.json", "README.md", "LICENSE", "src/index.js", "src/index.d.ts"]) {
    assert.ok(archive.files.some((file) => file.path === path), "Missing " + path);
  }
  await writeFile(join(cwd, "package.json"), JSON.stringify({ private: true }));
  await run(process.execPath, [
    npm, "install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "./" + archive.filename,
  ], { cwd });
  const installed = join(cwd, "node_modules", archive.name);
  const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.engines.node, ">=22");
  assert.deepEqual(manifest.dependencies ?? {}, {});
  assert.equal(manifest.repository.url, "git+https://github.com/exehassan94-ops/Orbyte.git");
  const readme = await readFile(join(installed, "README.md"), "utf8");
  assert.ok(readme.includes("](" + manifest.homepage + ")"), "Missing website link");
  assert.ok(readme.includes("https://github.com/exehassan94-ops/Orbyte/tree/main/docs"),
    "Missing online guides");
  assert.deepEqual(await readFile(join(installed, "LICENSE")), await readFile("LICENSE"));
  // Resolve exports from an independent consumer, outside package self-reference.
  await writeFile(join(cwd, "consumer.mjs"), `
    import assert from "node:assert/strict";
    import * as api from "orbyte-server";
    import { mkdir, writeFile } from "node:fs/promises";
    assert.deepEqual(Object.keys(api).sort(), ["Router", "cors", "createServer", "createStaticHandler", "json", "logger"]);
    await assert.rejects(import("orbyte-server/src/index.js"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
    const app = api.createServer({ port: 0 });
    app.use(api.logger({ write() {} }), api.cors());
    await mkdir("public");
    const serve = await api.createStaticHandler("./public");
    app.use((req, res, next) => req.path === "/" ? serve(req, res) : next());
    app.post("/echo", api.json(), (req, res) => res.json(req.body));
    app.get("/cookies", (req, res) => {
      res.cookie("theme", req.getCookie("theme"), { sameSite: "lax" })
        .clearCookie("old", { path: "/app" })
        .json({ theme: req.cookies.theme });
    });
    const server = await app.listen();
    try {
      const response = await fetch("http://127.0.0.1:" + server.address.port + "/echo", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ok: true }), signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ok: true });
      const cookies = await fetch("http://127.0.0.1:" + server.address.port + "/cookies", {
        headers: { Cookie: "theme=dark%20mode" }, signal: AbortSignal.timeout(5000),
      });
      assert.equal(cookies.status, 200);
      assert.deepEqual(await cookies.json(), { theme: "dark mode" });
      assert.deepEqual(cookies.headers.getSetCookie(), [
        "theme=dark%20mode; Path=/; SameSite=Lax",
        "old=; Max-Age=0; Path=/app; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
      ]);
      await writeFile("public/index.html", "नमस्ते");
      await serve.refresh();
      const home = await fetch("http://127.0.0.1:" + server.address.port + "/");
      assert.equal(home.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(await home.text(), "नमस्ते");
    } finally {
      await app.close();
    }
    assert.equal(server.activeConnections, 0);
  `);
  await run(process.execPath, ["consumer.mjs"], { cwd, timeout: 15000 });
  console.log(archive.filename, archive.files.length, "files. Offline install and consumer checks passed.");
  if (process.argv.includes("--types")) {
    const tools = resolve("tests/types/node_modules");
    await copyFile("tests/types/consumer.mts", join(cwd, "consumer.mts"));
    try {
      await run(process.execPath, [
        join(tools, "typescript/bin/tsc"), "--strict", "--noEmit", "--module", "NodeNext",
        "--target", "ES2022", "--lib", "ES2022", "--types", "node",
        "--typeRoots", join(tools, "@types"), "consumer.mts",
      ], { cwd });
    } catch (error) {
      console.error(error.stdout);
      throw error;
    }
    console.log("Strict TypeScript consumer checks passed.");
  }
} finally {
  await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
}
