import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { websiteConfig } from "../../playground/listener.js";
import { isPublished, movedPage } from "../../playground/assets.js";
import { pages, project } from "../../playground/pages.js";

test("Render never redirects a page back to its own hostname", () => {
  const host = "orbyte-server.onrender.com";
  const query = "from=old&path=%2Fdocs%2F";
  for (const { path } of pages) {
    for (const authority of [host, host.toUpperCase(), host + ":443", host + ".:10000"]) {
      assert.equal(movedPage(path, query, authority), null);
      assert.equal(movedPage(path + "index.html", query, authority), null);
    }
    for (const other of ["orbyte-qs8g.onrender.com", host + ".example.org", "[::1]:3000"]) {
      assert.equal(movedPage(path, query, other), "https://" + host + path + "?" + query);
    }
  }
  assert.equal(movedPage("/docs", query, host), null);
});

test("legacy redirects preserve page paths and queries on the static origin", () => {
  for (const { path } of pages) {
    const destination = "https://orbyte-server.onrender.com" + path;
    assert.equal(movedPage(path), destination);
    assert.equal(movedPage(path + "index.html", "from=old"), destination + "?from=old");
  }
  assert.equal(movedPage("/docs"), "https://orbyte-server.onrender.com/docs/");
  assert.equal(movedPage("//example.org"), null);
  assert.equal(movedPage("/google970fbb28caf0d059.html"), null);
});

async function checkSearchPages(base) {
  const origin = "https://orbyte-server.onrender.com";
  const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  const icon = "/assets/brand/orbyte-favicon.png";
  const get = async path => {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.status, 200, path);
    return response;
  };
  const favicon = await get(icon);
  assert.equal(favicon.headers.get("content-type"), "image/png");
  const bytes = Buffer.from(await favicon.arrayBuffer());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1254, 1254]);
  const robots = await get("/robots.txt");
  assert.match(robots.headers.get("content-type"), /^text\/plain/);
  assert.equal(await robots.text(), "User-agent: *\nAllow: /\n\nSitemap: " + origin + "/sitemap.xml\n");
  const sitemap = await get("/sitemap.xml");
  assert.match(sitemap.headers.get("content-type"), /^application\/xml/);
  const xml = await sitemap.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(urls, pages.map(page => origin + page.path));
  assert.ok(urls.includes(origin + "/docs/what-is-orbyte/"));
  assert.equal(new Set(urls).size, urls.length);
  assert.doesNotMatch(xml, /lastmod|#|index\.html/);
  const documents = new Map();
  const titles = new Set();
  const descriptions = new Set();
  const links = new Set();
  for (const url of urls) {
    const { pathname } = new URL(url);
    const response = await get(pathname);
    assert.equal(response.headers.get("x-robots-tag"), null);
    assert.match(response.headers.get("content-type"), /^text\/html/);
    const html = await response.text();
    documents.set(pathname, html);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<meta name="viewport" content="width=device-width/);
    assert.ok(html.includes('<link rel="icon" href="' + icon + '" type="image/png" sizes="1254x1254">'));
    assert.ok(html.includes('<link rel="canonical" href="' + url + '">'));
    assert.equal(html.match(/rel="canonical"/g)?.length, 1);
    const title = html.match(/<title>([^<]+)<\/title>/)[1];
    const fields = new Map([...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]+)"/g)]
      .map(([, key, value]) => [key, value]));
    titles.add(title);
    descriptions.add(fields.get("description"));
    assert.ok(fields.get("description"));
    assert.match(fields.get("robots"), /^index, follow/);
    assert.equal(fields.get("og:url"), url);
    assert.equal(fields.get("twitter:card"), "summary_large_image");
    for (const prefix of ["og:", "twitter:"]) {
      assert.equal(fields.get(prefix + "title"), title);
      assert.equal(fields.get(prefix + "description"), fields.get("description"));
      assert.equal(fields.get(prefix + "image"), origin + "/assets/brand/orbyte-banner.png");
      assert.ok(fields.get(prefix + "image:alt"));
    }
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
    assert.equal(schema["@context"], "https://schema.org");
    if (pathname === "/" || pathname === project.overview) {
      const software = pathname === "/" ? schema.about : schema.mainEntity;
      assert.equal(software["@id"], manifest.homepage + "#software");
      assert.equal(software.author.name, manifest.author);
      assert.equal(software.codeRepository, manifest.repository.url.slice(4, -4));
      assert.ok(software.alternateName.includes(manifest.name));
      assert.ok(software.sameAs.includes("https://www.npmjs.com/package/" + manifest.name));
      assert.ok(html.includes(manifest.author) && html.includes(software.codeRepository));
      assert.ok(html.includes(software.sameAs[0]));
    }
    if (pathname === "/") {
      assert.equal(schema.name, "Orbyte");
      assert.equal(schema.alternateName, "Orbyte HTTP Server");
      assert.ok(html.includes('href="' + project.overview + '"'));
      assert.equal(schema["@type"], "WebSite");
      assert.equal(schema.url, url);
      assert.equal(schema.about["@type"], "SoftwareSourceCode");
    } else {
      assert.doesNotMatch(html, /<script[^>]+src=/);
      const trail = schema.breadcrumb ?? schema;
      assert.equal(trail["@type"], "BreadcrumbList");
      assert.equal(trail.itemListElement.at(-1).item, url);
      for (const [index, entry] of trail.itemListElement.entries()) {
        assert.ok(urls.includes(entry.item));
        assert.equal(entry.position, index + 1);
        assert.ok(html.includes(">" + entry.name + "<"));
      }
    }
    for (const [, target] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const link = new URL(target, url);
      if (link.origin === origin && !target.startsWith(origin)) links.add(link.href);
    }
    for (const alias of [pathname + "index.html", ...(pathname === "/" ? [] : [pathname.slice(0, -1)])]) {
      const redirect = await fetch(base + alias + "?src=test", { redirect: "manual" });
      assert.equal(redirect.status, 308);
      assert.equal(redirect.headers.get("location"), pathname + "?src=test");
    }
  }
  assert.equal(titles.size, urls.length);
  assert.equal(descriptions.size, urls.length);
  for (const url of urls.slice(1)) assert.ok(links.has(url), "Unlinked page " + url);
  for (const link of links) {
    const { pathname, hash } = new URL(link);
    if (hash) assert.ok(documents.get(pathname)?.includes('id="' + hash.slice(1) + '"'), link);
    if (!documents.has(pathname)) await (await get(pathname)).arrayBuffer();
  }
  const banner = await get("/assets/brand/orbyte-banner.png");
  assert.equal(banner.headers.get("content-type"), "image/png");
  const png = Buffer.from(await banner.arrayBuffer());
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2172, 724]);
  assert.equal((await fetch(base + "/docs/unknown/")).status, 404);
}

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
  await t.test("crawl sitemap, metadata, structured data, links and redirects", () => checkSearchPages(base));
  const verification = await fetch(base + "/google970fbb28caf0d059.html", { redirect: "error" });
  assert.equal(verification.status, 200);
  assert.deepEqual(Buffer.from(await verification.arrayBuffer()),
    Buffer.from("google-site-verification: google970fbb28caf0d059.html"));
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
  const stages = html.match(/<div class="steps"[^>]*>(.*?)<\/div>/s)?.[1] ?? "";
  const names = [...stages.matchAll(/aria-label="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(names).size, 8);
  assert.equal(names[0], "01 Browser");
  assert.equal(names.at(-1), "08 Browser");
  const copyButtons = html.match(/<button\b[^>]*\bdata-copy=""[^>]*>/g) ?? [];
  assert.equal(copyButtons.length, 2);
  assert.match(copyButtons[0], /aria-label="Copy Orbyte installation command"/);
  assert.match(copyButtons[1], /aria-label="Copy JavaScript example"/);
  const roadmap = html.match(/<section[^>]*id="roadmap"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(roadmap);
  assert.match(html, /npm install orbyte-server/);
  assert.match(roadmap, /v0\.2\.0<\/span>Static files and HTTP uploads<small>Published/);
  assert.match(roadmap, /v0\.2\.1<\/span>Ports, routing and file downloads<small>Published/);
  assert.match(roadmap, /v0\.3\.0<\/span>Streaming uploads and diagnostics<small>Published/);
  assert.match(roadmap, /v0\.3\.1<\/span>Static files, cancellation and memory<small>Latest/);
  assert.ok(roadmap.includes("/Orbyte/releases/tag/v0.3.1"));
  assert.ok(roadmap.includes("https://www.npmjs.com/package/orbyte-server/v/0.3.1"));
  assert.ok(roadmap.includes("/Orbyte/releases/tag/v0.3.0"));
  assert.ok(roadmap.includes("/Orbyte/releases/tag/v0.2.1"));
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
  assert.ok(assets.has("/assets/brand/orbyte-favicon.png"));
  assert.ok(assets.has("/styles.css"));
  assert.doesNotMatch(html, /<img\b[^>]*src="[^"]+\.png"/i);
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
