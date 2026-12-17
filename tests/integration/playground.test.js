import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { websiteConfig } from "../../playground/listener.js";
import { isPublished } from "../../playground/assets.js";

test("Orbyte serves the pre-rendered React website and its assets", { timeout: 45000 }, async (t) => {
  const child = spawn(process.execPath, ["server.js", "0"], {
    cwd: new URL("../../playground/", import.meta.url), windowsHide: true, timeout: 44000,
    env: { ...process.env, RENDER: "false", PORT: "10000" },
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
  assert.match(page.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.equal(page.headers.get("strict-transport-security"), null);
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal(page.headers.get("cross-origin-opener-policy"), "same-origin");
  assert.equal(page.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.match(page.headers.get("permissions-policy"), /camera=\(\)/);
  assert.equal(page.headers.get("set-cookie"), null);
  assert.equal((await fetch(base, { method: "DELETE" })).status, 405);
  assert.equal((await fetch(base, { method: "POST", body: "data" })).status, 413);
  const html = await page.text();
  const roadmap = html.match(/<section[^>]*id="roadmap"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(roadmap);
  assert.match(html, /npm install orbyte-server/);
  assert.match(roadmap, /v0\.2\.0<\/span>Static files and HTTP uploads<small>Latest/);
  assert.ok(roadmap.includes("https://www.npmjs.com/package/orbyte-server/v/0.2.0"));
  assert.ok(roadmap.includes("/Orbyte/releases/tag/v0.2.0"));
  assert.equal(roadmap.match(/<small>Latest/g)?.length, 1);
  assert.match(roadmap, /v0\.1\.0<\/span>First public npm release<small>Published<\/small>/);
  assert.ok(roadmap.includes('href="https://www.npmjs.com/package/orbyte-server/v/0.1.0"'));
  assert.doesNotMatch(roadmap, /prepare the first npm release|First public npm release<small>Planned/i);
  const footer = html.match(/<footer>([\s\S]*?)<\/footer>/)?.[1];
  assert.ok(footer);
  assert.doesNotMatch(footer, /sample details|example\.com/i);
  const contact = footer.match(/href="mailto:([^"]+)">([^<]+)<\/a>/);
  assert.ok(contact && contact[1] === contact[2]);
  const phone = footer.match(/href="tel:(\+\d+)">([^<]+)<\/a>/);
  assert.ok(phone && phone[1] === phone[2].replaceAll(" ", ""));
  assert.match(footer, /href="#home" aria-label="Back to top"/);
  assert.ok(footer.includes('href="https://github.com/exehassan94-ops/Orbyte"'));
  assert.match(html, /<footer\b[^>]*>[\s\S]*href="LICENSE\.txt">MIT License<\/a>[\s\S]*<\/footer>/);
  assert.match(html, /<h1 id="headline">/);
  assert.match(html, /<script type="module" src="app.js"/);
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  const assets = new Set([...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)]
    .map((match) => match[1]).filter((path) => new URL(path, base).origin === base));
  assert.ok(assets.has("assets/server.svg"));
  assert.ok(assets.has("assets/brand/mark.svg"));
  assert.ok(![...assets].some(path => /\.png$/i.test(path)), "Keep source PNGs out of page assets");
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
  assert.equal(missing.headers.get("x-frame-options"), "DENY");
  await missing.text();
});

test("only explicit website outputs can be requested", () => {
  for (const path of [null, "/.env", "/credentials.json", "/app.js.map", "/assets/../app.js", "/old.js"]) {
    assert.ok(!isPublished(path));
  }
});

test("Render uses PORT and prebuilt assets while local previews stay private", () => {
  assert.deepEqual(websiteConfig({ RENDER: "true", PORT: "12345" }, "8080"), {
    host: "0.0.0.0", port: 12345, buildOnStart: false,
  });
  assert.deepEqual(websiteConfig({ PORT: "12345" }), {
    host: "127.0.0.1", port: 3000, buildOnStart: true,
  });
  for (const PORT of [undefined, "", "0", "-1", "65536", "1234abc"]) {
    assert.throws(() => websiteConfig({ RENDER: "true", PORT }), RangeError);
  }
});
