import assert from "node:assert/strict";
import { test } from "node:test";
import { RequestParser } from "../../src/http/parser/request-parser.js";
import { Router } from "../../src/router/router.js";

test("method overlaps and encoded literals work in either registration order", () => {
  for (const reverse of [true, false]) {
    const router = new Router();
    const routes = [["GET", "/users/me"], ["POST", "/users/:id"], ["HEAD", "/users/:id"]];
    for (const [method, path] of reverse ? routes.reverse() : routes) router.register(method, path, () => {});
    assert.equal(router.resolve("POST", "/users/me").params.id, "me");
    assert.equal(router.resolve("HEAD", "/users/me").method, "HEAD");
    assert.deepEqual(router.allowedMethods("/users/me"), ["GET", "POST", "HEAD", "OPTIONS"]);
    router.register("GET", "/caf%C3%A9", () => {});
    assert.equal(router.match("GET", "/caf%c3%a9").path, "/caf%C3%A9");
    assert.throws(() => router.register("GET", "/caf%c3%a9", () => {}), /Duplicate/);
  }
});

test("HEAD falls back to GET with params and explicit HEAD wins", () => {
  const get = () => {};
  const head = () => {};
  const router = new Router().register("GET", "/a/:id", get);
  assert.equal(router.resolve("HEAD", "/a/8").handler, get);
  assert.equal(router.resolve("HEAD", "/a/8").params.id, "8");
  router.register("HEAD", "/a/:key", head);
  assert.equal(router.resolve("HEAD", "/a/8").handler, head);
  assert.equal(router.resolve("HEAD", "/a/8").params.key, "8");
});

test("automatic OPTIONS and 405 share an ordered path-specific Allow", () => {
  const router = new Router()
    .register("POST", "/users/:id", () => {})
    .register("GET", "/users/:id", () => {})
    .register("DELETE", "/users/admin", () => {});
  const headers = { Allow: "GET, POST, HEAD, OPTIONS" };
  assert.deepEqual(router.resolve("OPTIONS", "/users/2"), { status: 204, headers });
  assert.deepEqual(router.resolve("PATCH", "/users/2"), { status: 405, headers });
  assert.equal(router.resolve("GET", "/users/admin").params.id, "admin");
  assert.equal(router.resolve("HEAD", "/users/admin").method, "GET");
  for (const method of ["PATCH", "OPTIONS"]) {
    assert.equal(router.resolve(method, "/users/admin").headers.Allow, "GET, POST, DELETE, HEAD, OPTIONS");
  }
});

test("explicit OPTIONS overrides only its resource and OPTIONS * covers the server", () => {
  const handler = () => {};
  const router = new Router().register("OPTIONS", "/", handler).register("PUT", "/x", handler);
  assert.equal(router.resolve("OPTIONS", "/").handler, handler);
  const { request } = new RequestParser().push(Buffer.from("OPTIONS * HTTP/1.1\r\nHost: local\r\n\r\n"));
  assert.deepEqual(router.resolve(request.method, request.path),
    { status: 204, headers: { Allow: "PUT, OPTIONS" } });
});

test("distinguishes missing paths, unsupported methods and invalid parameter encoding", () => {
  const router = new Router().register("GET", "/a/:id", () => {});
  assert.equal(router.resolve("GET", "/missing").status, 404);
  assert.equal(router.resolve("OPTIONS", "/missing").status, 404);
  assert.equal(router.resolve("CUSTOM", "/a/1").status, 501);
  assert.equal(router.resolve("GET", "/a/%FF").status, 400);
});

test("parameters are decoded once after splitting and isolated per lookup", () => {
  const router = new Router().register("GET", "/users/:id/posts/:slug", () => {});
  const first = router.match("GET", "/users/42/posts/caf%C3%A9%2B%2Fx");
  const other = router.match("GET", "/users/7/posts/%252F");
  assert.deepEqual({ ...first.params }, { id: "42", slug: "café+/x" });
  assert.deepEqual({ ...other.params }, { id: "7", slug: "%2F" });
  assert.equal(router.match("GET", "/users//posts/x"), null);
  assert.equal(router.match("GET", "/users/1/posts/x/"), null);
  assert.throws(() => router.match("GET", "/users/%ff/posts/x"), URIError);
});

test("exact then leftmost literal wins regardless of registration order", () => {
  const paths = ["/:group/new", "/users/:id", "/users/new"];
  for (const order of [paths, [...paths].reverse()]) {
    const router = new Router();
    for (const path of order) router.register("GET", path, () => {});
    assert.equal(router.match("GET", "/users/new").path, "/users/new");
    assert.equal(router.match("GET", "/teams/new").params.group, "teams");
    router.register("GET", "/:category/edit", () => {});
    assert.equal(router.match("GET", "/users/edit").path, "/users/:id");
  }
});

test("rejects ambiguous registrations and supports method-specific parameter names", () => {
  const router = new Router().register("GET", "/users/:id", () => {});
  assert.throws(() => router.register("GET", "/users/:name", () => {}), /Duplicate/);
  for (const path of ["/:", "/:1", "/:a-b", "/:a/:a"]) {
    assert.throws(() => router.register("GET", path, () => {}), TypeError);
  }
  router.register("POST", "/users/:__proto__", () => {});
  const { params } = router.match("POST", "/users/42");
  assert.equal(Object.getPrototypeOf(params), null);
  assert.equal(params.__proto__, "42");
  assert.equal(router.match("GET", "/users/42").params.id, "42");
});

test("registers root and nested routes without invoking handlers", () => {
  const router = new Router();
  const root = () => assert.fail("Matching must not run the handler");
  const nested = async () => "nested";
  router.register("GET", "/", root).register("GET", "/users/settings", nested);
  assert.deepEqual(router.match("GET", "/"), { method: "GET", path: "/", handler: root });
  assert.equal(router.match("GET", "/users/settings").handler, nested);
  assert.equal(router.match("GET", "/missing"), null);
});

test("each supported method has its own slot on the same path", () => {
  const router = new Router();
  const handlers = new Map();
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
    const handler = () => method;
    handlers.set(method, handler);
    router.register(method, "/items", handler);
  }
  for (const [method, handler] of handlers) {
    assert.equal(router.match(method, "/items").handler, handler);
  }
  assert.equal(router.match("get", "/items"), null);
  assert.equal(router.match("OPTIONS", null), null);
});

test("exact matches preserve case, separators and percent escapes", () => {
  const router = new Router().register("GET", "/a/b", () => {});
  for (const path of ["/A/b", "/a", "/a/b/", "/a//b", "/a%2Fb", "/a/b/c", "/a/b?q=1"]) {
    assert.equal(router.match("GET", path), null, path);
  }
  assert.equal(router.match("HEAD", "/a/b"), null);
  assert.equal(router.match("POST", "/a/b"), null);
});

test("the parsed path selects a route while repeated query values remain available", async () => {
  const router = new Router().register("GET", "/a%2Fb", async (req) => req.query.getAll("id"));
  const wire = Buffer.from("GET /a%2Fb?id=1&id=2 HTTP/1.1\r\nHost: localhost\r\n\r\n");
  const { request } = new RequestParser().push(wire);
  const route = router.match(request.method, request.path);
  assert.deepEqual(await route.handler(request), ["1", "2"]);
  assert.equal(router.match("GET", "/a/b"), null);
});

test("duplicate or mutated registrations cannot overwrite existing handlers", () => {
  const original = () => "first";
  const router = new Router().register("GET", "/users", original);
  assert.throws(() => router.register("GET", "/users", () => "second"), /Duplicate route/);
  const route = router.match("GET", "/users");
  assert.throws(() => { route.handler = null; }, TypeError);
  assert.equal(router.match("GET", "/users").handler, original);
  assert.equal(new Router().match("GET", "/users"), null);
});

test("rejects invalid registrations without reserving a route", () => {
  const router = new Router();
  const handler = () => {};
  for (const method of ["get", " GET", "TRACE", null]) {
    assert.throws(() => router.register(method, "/", handler), TypeError);
  }
  for (const path of [null, "", "*", "relative", "/a?b", "/a#b", "/a b", "/a\\b", "/%", "/%xz", "/\n"]) {
    assert.throws(() => router.register("GET", path, handler), TypeError);
  }
  assert.throws(() => router.register("GET", "/", null), TypeError);
  assert.equal(router.match("GET", "/"), null);
});

test("terminal wildcards respect method, specificity, decoding and slash boundaries", () => {
  const router = new Router();
  const noop = () => {};
  router.register("GET", "/*", noop);
  router.register("GET", "/files/*path", noop);
  router.register("GET", "/files/:id", noop);
  router.register("POST", "/files/*rest", noop);
  assert.equal(router.match("GET", "/files/a").params.id, "a");
  assert.equal(router.match("GET", "/files/").params.path, "");
  assert.equal(router.match("GET", "/files").params["*"], "files");
  assert.equal(router.match("HEAD", "/files/a/b"), null);
  assert.equal(router.resolve("HEAD", "/files/a/%252F").params.path, "a/%2F");
  assert.equal(router.resolve("POST", "/files/x/y").params.rest, "x/y");
  assert.equal(router.resolve("OPTIONS", "/files/x/y").headers.Allow, "GET, POST, HEAD, OPTIONS");
  assert.equal(router.resolve("GET", "/files/%FF").status, 400);
  assert.throws(() => router.register("GET", "/files/*other", noop), /Duplicate/);
  for (const path of ["/a/*/b", "/:id/*id", "/**"]) {
    assert.throws(() => router.register("GET", path, noop), TypeError);
  }
});
