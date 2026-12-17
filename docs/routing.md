# Routing

Run `node examples/routing/server.js` and visit
[the profile](http://127.0.0.1:8080/users/me) or
[a nested resource](http://127.0.0.1:8080/users/42/posts/7?tag=tcp&tag=http).
Stop the example before running another listener.

## Path parameters and query strings

Add these routes before `app.listen` in the [quick start](getting-started.md).

```js
app.get("/items/:id", (req, res) => {
  res.json({ id: req.params.id, tags: req.query.getAll("tag") });
});
app.get("/items/latest", (_, res) => res.redirect("/items/42"));
app.delete("/items/:id", (_, res) => res.empty());
```

`GET /items/42?tag=tcp&tag=http` returns `{"id":"42","tags":["tcp","http"]}`.
The DELETE example demonstrates a 204 response without storing data.

## Matching rules

1. Register a path starting with `/`. Keep query strings out of the pattern.
   Literal segments are case sensitive and stay encoded. A trailing slash matters.
2. Within each method, exact paths win. Otherwise the first differing literal segment wins over
   a parameter. Each `:name` matches one nonempty segment. Names start with
   a letter or underscore and can also contain digits. Use unique names.
3. DELETE on `/items/latest` reaches DELETE `/items/:id` with id `latest`.
   Allow includes all matching methods. Hex digits in percent escapes ignore case.
   Duplicate methods for equivalent patterns fail during registration.
4. Parameters are decoded once after matching. Validate them before use.
   Encoded separators can appear in decoded values. Avoid using them as file paths.

An explicit HEAD handler wins over GET fallback. OPTIONS on a known path
defaults to 204 with Allow. `OPTIONS *` describes server-wide methods.
Unknown paths produce 404 for supported methods. Unsupported methods reaching
the router produce 501. See [all registration methods](api.md#application).
