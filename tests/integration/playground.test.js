import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { test } from "node:test";

test("Orbyte serves the pre-rendered React website and its assets", { timeout: 45000 }, async (t) => {
  const child = spawn(process.execPath, ["server.js", "0"], {
    cwd: new URL("../../playground/", import.meta.url), windowsHide: true, timeout: 44000,
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  const output = createInterface({ input: child.stdout });
  const { value } = await output[Symbol.asyncIterator]().next();
  assert.match(value, /Listening on 127\.0\.0\.1:\d+$/);
  const base = "http://127.0.0.1:" + value.split(":").at(-1);
  const page = await fetch(base);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
  const html = await page.text();
  assert.match(html, /<footer\b[^>]*>[\s\S]*href="LICENSE\.txt">MIT License<\/a>[\s\S]*<\/footer>/);
  assert.match(html, /<h1 id="headline">/);
  assert.match(html, /<script type="module" src="app.js"/);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  const assets = new Set([...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)]
    .map((match) => match[1]).filter((path) => !path.startsWith("http")));
  assert.ok(assets.has("assets/server.svg"));
  assert.ok(assets.has("LICENSE.txt"));
  assert.ok(assets.has("notices.txt"));
  for (const path of assets) {
    const response = await fetch(new URL(path, base));
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const data = await response.text();
    assert.ok(data.length > 0);
    if (path === "notices.txt") {
      for (const name of ["react", "react-dom", "scheduler"]) {
        assert.ok(data.includes(name + "\n\nMIT License"));
      }
    }
    if (path === "LICENSE.txt") {
      assert.equal(data, await readFile(new URL("../../LICENSE", import.meta.url), "utf8"));
    }
  }
  const missing = await fetch(base + "/server.js");
  assert.equal(missing.status, 404);
  await missing.text();
});
