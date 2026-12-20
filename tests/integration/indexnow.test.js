import assert from "node:assert/strict";
import { test } from "node:test";
import { notify } from "../../scripts/indexnow.js";
import { origin } from "../../playground/assets.js";
import { pages } from "../../playground/pages.js";
import { sitemap } from "../../playground/seo.js";

test("IndexNow checks ownership, skips unchanged pages and reports submission errors", async () => {
  const key = "a".repeat(32);
  const posts = [];
  let content = "";
  let status = 202;
  async function request(url, options) {
    assert.equal(options.redirect, "error");
    if (options.method === "POST") {
      assert.equal(url, "https://api.indexnow.org/indexnow");
      posts.push(JSON.parse(options.body));
      return new Response(null, { status });
    }
    if (url.endsWith(".txt")) return new Response(key);
    if (url.endsWith("sitemap.xml")) return new Response(sitemap(origin + "/"));
    return new Response('<link rel="canonical" href="' + url + '">' + (url === origin + "/" ? content : ""));
  }
  await assert.rejects(notify("b".repeat(32), {}, request), /Ownership/);
  const first = await notify(key, {}, request);
  assert.deepEqual(posts[0].urlList, pages.map(page => origin + page.path));
  await notify(key, first, request);
  assert.equal(posts.length, 1);
  content = "update";
  status = 429;
  await assert.rejects(notify(key, first, request), /429/);
  status = 200;
  await notify(key, first, request);
  assert.deepEqual(posts.at(-1).urlList, [origin + "/"]);
  content = '<meta name="robots" content="noindex">';
  await assert.rejects(notify(key, first, request), /indexing policy/);
  assert.equal(posts.length, 3);
});
