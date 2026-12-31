import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { websiteConfig } from "../../playground/listener.js";
import { canonicalOrigin, isPublished, movedPage, origin } from "../../playground/assets.js";
import manifest from "../../package.json" with { type: "json" };
import published from "../../playground/published.json" with { type: "json" };
import { pages, project } from "../../playground/pages.js";

const immutable = "public, max-age=31536000, immutable";

test("an unpublished candidate does not change website release links", async t => {
  const root = await mkdtemp(join(tmpdir(), "orbyte-candidate-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const site = join(root, "playground");
  await mkdir(site);
  await writeFile(join(root, "package.json"), JSON.stringify({ ...manifest, version: "99.0.0-dev.1" }));
  for (const file of ["pages.js", "published.json"]) {
    await copyFile(new URL("../../playground/" + file, import.meta.url), join(site, file));
  }
  const { release } = await import(pathToFileURL(join(site, "pages.js")).href);
  assert.equal(release.tag, "v" + published.version);
  assert.equal(release.npm, project.npm + "/v/" + published.version);
  assert.equal(release.notes, project.repository + "/releases/tag/v" + published.version);
});

test("canonical origin defaults to package metadata and rejects unsafe overrides", () => {
  assert.equal(canonicalOrigin(), new URL(manifest.homepage).origin);
  assert.equal(canonicalOrigin("https://DOCS.example.org:443/"), "https://docs.example.org");
  for (const value of ["", "http://example.org", "https://a@b", "https://example.org/..",
    "https://a?b", "https://a#b", "https://a\\b", "https://a..b", "https://a:0", "https://a:99999"]) {
    assert.throws(() => canonicalOrigin(value), TypeError);
  }
});

test("Render compares the normalized hostname and effective HTTPS port", () => {
  const { hostname: host, port } = new URL(origin);
  const effective = port || "443";
  const same = [host.toUpperCase() + ":" + effective, host + ".:0" + effective];
  const different = ["old." + host, host + ".example.org", "[::1]:3000",
    host + ".:" + (effective === "10000" ? "8443" : "10000")];
  (port ? different : same).push(host, host + ".", host + ":443");
  const query = "from=old&path=%2Fdocs%2F";
  for (const { path } of pages) {
    for (const authority of same) {
      assert.equal(movedPage(path, query, authority), null);
      assert.equal(movedPage(path + "index.html", query, authority), null);
    }
    for (const other of different) {
      assert.equal(movedPage(path, query, other), origin + path + "?" + query);
      assert.equal(movedPage(path + "index.html", query, other), origin + path + "?" + query);
    }
  }
  assert.equal(movedPage("/docs", query, host + ":" + effective), null);
});

test("legacy redirects preserve page paths and queries on the static origin", () => {
  for (const { path } of pages) {
    const destination = origin + path;
    assert.equal(movedPage(path), destination);
    assert.equal(movedPage(path + "index.html", "from=old"), destination + "?from=old");
  }
  assert.equal(movedPage("/docs"), origin + "/docs/");
  assert.equal(movedPage("//example.org"), null);
  assert.equal(movedPage("/google970fbb28caf0d059.html"), null);
  assert.equal(movedPage("/BingSiteAuth.xml", null, "legacy.example.org"), null);
});

async function checkSearchPages(base) {
  const icon = "/assets/brand/orbyte-favicon.png";
  const get = async path => {
    const response = await fetch(base + path, { redirect: "manual" });
    assert.equal(response.status, 200, path);
    return response;
  };
  const favicon = await get(icon);
  assert.equal(favicon.headers.get("content-type"), "image/png");
  const bytes = Buffer.from(await favicon.arrayBuffer());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [96, 96]);
  assert.ok(bytes.length < 20_000, "Keep the favicon under 20 KB");
  const iconFile = await get("/favicon.ico");
  assert.equal(iconFile.headers.get("content-type"), "image/x-icon");
  const ico = Buffer.from(await iconFile.arrayBuffer());
  assert.deepEqual([...ico.subarray(0, 8)], [0, 0, 1, 0, 1, 0, 96, 96]);
  assert.equal(ico.readUInt32LE(14), bytes.length);
  assert.equal(ico.readUInt32LE(18), 22);
  assert.deepEqual(ico.subarray(22), bytes);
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
    assert.equal(response.headers.get("cache-control"), "no-cache");
    assert.match(response.headers.get("content-type"), /^text\/html/);
    const html = await response.text();
    documents.set(pathname, html);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(html, /<html lang="en">/);
    assert.match(html, /<meta name="viewport" content="width=device-width/);
    assert.ok(html.includes('<link rel="icon" href="' + icon + '" type="image/png" sizes="96x96">'));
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
      assert.equal(software["@id"], origin + "/#software");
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
  assert.ok(png.length < 500_000, "Keep the sharing banner under 500 KB");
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
  const bing = await fetch(base + "/BingSiteAuth.xml", { redirect: "error" });
  assert.equal(bing.status, 200);
  assert.equal(bing.headers.get("content-type"), "application/xml");
  const original = await readFile(new URL("../../playground/public/BingSiteAuth.xml", import.meta.url));
  assert.deepEqual(Buffer.from(await bing.arrayBuffer()), original);
  assert.deepEqual(await readFile(new URL("../../playground/dist/BingSiteAuth.xml", import.meta.url)), original);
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
  const script = html.match(/<script type="module" src="(\/bundles\/app-[a-f0-9]{24}\.js)"/);
  assert.ok(script);
  const clientBundle = await (await fetch(base + script[1])).text();
  assert.ok(clientBundle.includes(project.npm + "/v/" + published.version));
  assert.ok(clientBundle.includes(project.repository + "/releases/tag/v" + published.version));
  assert.ok(!clientBundle.includes(manifest.scripts["test:soak"]));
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
  assert.equal(roadmap.match(/<span>([^<]+)<\/span>[^<]+<small>Latest<\/small>/)?.[1], "v" + published.version);
  assert.ok(roadmap.includes("/Orbyte/releases/tag/v" + published.version + '"'));
  assert.ok(roadmap.includes(project.npm + "/v/" + published.version + '">Orbyte v' + published.version + "</a>"));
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
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  const assets = new Set([...html.matchAll(/(?:src|href)="([^"#][^"]*)"/g)]
    .map((match) => match[1]).filter((path) => new URL(path, base).origin === base));
  assert.ok(assets.has("assets/server.svg"));
  assert.ok(assets.has("/assets/brand/orbyte-favicon.png"));
  assert.equal((await fetch(base + "/assets/brand/orbyte-logo.png")).status, 404);
  assert.ok([...assets].some(path => /^\/bundles\/styles-[a-f0-9]{24}\.css$/.test(path)));
  assert.doesNotMatch(html, /<img\b[^>]*src="[^"]+\.png"/i);
  assert.ok(assets.has("LICENSE.txt"));
  assert.ok(assets.has("notices.txt"));
  for (const path of assets) {
    const response = await fetch(new URL(path, base));
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    const data = await response.text();
    assert.ok(data.length > 0);
    if (path.startsWith("/bundles/")) {
      assert.equal(response.headers.get("cache-control"), immutable);
      const hash = createHash("sha256").update(data).digest("hex").slice(0, 24);
      assert.ok(path.includes("-" + hash + "."));
      for (const [options, status] of [
        [{ method: "HEAD" }, 200],
        [{ headers: { Range: "bytes=0-3" } }, 206],
        [{ headers: { "If-None-Match": response.headers.get("etag") } }, 304],
      ]) {
        const check = await fetch(new URL(path, base), options);
        assert.equal(check.status, status);
        assert.equal(check.headers.get("cache-control"), immutable);
        await check.arrayBuffer();
      }
    } else {
      assert.equal(response.headers.get("cache-control"), "no-cache", path);
    }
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
  assert.equal(missing.headers.get("x-robots-tag"), "noindex");
  assert.equal(missing.headers.get("cache-control"), "no-store");
  const errorPage = await missing.text();
  assert.match(errorPage, /<h1>Page not found<\/h1>/);
  const robot = errorPage.match(/src="(\/bundles\/missing-[a-f0-9]{24}\.js)"/);
  assert.ok(robot);
  const behavior = await fetch(base + robot[1]);
  assert.equal(behavior.status, 200);
  assert.equal(behavior.headers.get("cache-control"), immutable);
  assert.match(await behavior.text(), /pointermove/);
  assert.match(errorPage, /href="\/docs\/"/);
  assert.match(errorPage, /name="robots" content="noindex"/);
  assert.equal(errorPage, await readFile(new URL("../../playground/dist/404.html", import.meta.url), "utf8"));
  const absent = await fetch(base + "/bundles/app-000000000000000000000000.js", { method: "HEAD" });
  assert.equal(absent.status, 404);
  assert.equal(absent.headers.get("cache-control"), "no-store");
  assert.equal(await absent.text(), "");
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
