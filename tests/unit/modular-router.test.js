import assert from "node:assert/strict";
import { test } from "node:test";
import { Router } from "../../src/index.js";
import { compileRouter } from "../../src/router/modular-router.js";

const noop = () => {};

test("registers all seven methods and chains", () => {
  const router = Router();
  const methods = ["get", "post", "put", "patch", "delete", "head", "options"];
  for (const method of methods) assert.equal(router[method]("/x", noop), router);
  assert.deepEqual(compileRouter(router).map((r) => r.method),
    ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
});

test("works with and without new", () => {
  assert.equal(typeof new Router().get, "function");
  assert.equal(typeof Router().get, "function");
});

test("middleware applies only to later routes, in order", () => {
  const a = () => {}, b = () => {}, h = () => {};
  const router = Router();
  router.get("/before", h).use(a).get("/mid", h).use(b).get("/after", h, h);
  const routes = Object.fromEntries(compileRouter(router).map((r) => [r.path, r.handlers]));
  assert.deepEqual(routes["/before"], [h]);
  assert.deepEqual(routes["/mid"], [a, h]);
  assert.deepEqual(routes["/after"], [a, b, h, h]);
});

test("nested routers compose prefixes and outer middleware", () => {
  const mw = () => {}, h = () => {};
  const inner = Router().get("/", h).get("/:id", h);
  const outer = Router().use(mw).use("/users/", inner);
  const root = Router().use("/api", outer);
  assert.deepEqual(compileRouter(root).map((r) => [r.path, r.handlers.length]),
    [["/api/users", 2], ["/api/users/:id", 2]]);
});

test("instances are isolated and can be mounted twice", () => {
  const a = Router().get("/a", noop);
  const b = Router().get("/b", noop);
  assert.deepEqual(compileRouter(b).map((r) => r.path), ["/b"]);
  assert.deepEqual(compileRouter(a, "/v1").map((r) => r.path), ["/v1/a"]);
  assert.deepEqual(compileRouter(a, "/v2").map((r) => r.path), ["/v2/a"]);
});

test("locks after mounting", () => {
  const router = Router().get("/a", noop);
  compileRouter(router);
  assert.throws(() => router.get("/b", noop), /already mounted/);
  assert.throws(() => router.use(noop), /already mounted/);
});

test("rejects invalid input", () => {
  const router = Router();
  assert.throws(() => router.get("nope", noop), TypeError);
  assert.throws(() => router.get("/x?q=1", noop), TypeError);
  assert.throws(() => router.get("/x"), TypeError);
  assert.throws(() => router.get("/x", "no"), TypeError);
  assert.throws(() => router.use(), TypeError);
  assert.throws(() => router.use("/x", noop), /Path-scoped/);
  assert.throws(() => router.use("bad", Router()), TypeError);
  assert.throws(() => router.use(router), TypeError);
  assert.throws(() => compileRouter({}), TypeError);
});
