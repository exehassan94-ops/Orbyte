import assert from "node:assert/strict";
import { test } from "node:test";
import { listen, message } from "../conformance/wire.js";

test("serialization callbacks cannot reenter the reply or mutate its headers", async t => {
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    res.json({ toJSON() {
      assert.throws(() => res.text("inner"), /no longer open/);
      assert.throws(() => res.status(202), /no longer open/);
      assert.throws(() => res.setHeader("X-Nested", "yes"), /no longer open/);
      return "outer";
    } });
  }));
  const wire = await exchange(message("GET /"));
  assert.match(wire, /^HTTP\/1.1 200 .*"outer"$/s);
  assert.doesNotMatch(wire, /inner|X-Nested/);
});

test("failed preparation permits error recovery but a sealed reply cannot be reused", async t => {
  let retained;
  const { exchange } = await listen(t, app => app.get("/", (_, res) => {
    retained = res;
    res.json(1n);
  }).onError((_, req, res) => res.status(422).text("recovered")));
  assert.match(await exchange(message("GET /")), /^HTTP\/1.1 422 .*recovered$/s);
  assert.throws(() => retained.empty(), /no longer open/);
  assert.throws(() => retained.setHeader("X-Late", "1"), /no longer open/);
});

test("a missing reply cannot accept late writes after a fallback", async t => {
  let retained;
  const { exchange } = await listen(t, app => app.get("/", (_, res) => { retained = res; }));
  assert.match(await exchange(message("GET /")), /^HTTP\/1.1 500 /);
  assert.throws(() => retained.status(201), /no longer open/);
  assert.throws(() => retained.text("late"), /no longer open/);
});
