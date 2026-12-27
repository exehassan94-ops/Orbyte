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

## Modular routers

`Router()` groups routes and middleware so they can be mounted under a prefix.

```js
import { createServer, Router, json } from "orbyte-server";

const app = createServer();
const users = Router();
users.get("/", (_, res) => res.json({ message: "Users fetched" }));
users.get("/:id", (req, res) => res.json({ id: req.params.id }));
users.post("/", (_, res) => res.status(201).json({ message: "User created" }));

app.use(json());
app.use("/api/users", users);
```

- `get`, `post`, `put`, `patch`, `delete`, `head` and `options` accept one or more handlers.
- `router.use(...middleware)` runs before routes declared after it. Nest with `router.use("/prefix", child)`.
- Mounting copies the routes into the app's own resolver, so params, `req.route`, HEAD,
  OPTIONS, 404, 405 with `Allow`, and duplicate detection behave exactly like `app.get`.
  A conflicting route throws when `app.use` runs.
- Order: global `app.use` middleware, router middleware (outer first), route handlers.
  Errors reach `app.onError`.
- A path of `/` under a prefix maps to the prefix itself. Trailing slashes on prefixes are removed.
- A router locks on its first mount, so registering afterward throws. One router can be mounted at several prefixes.
- Router middleware runs only for that router's routes, not for unmatched paths under the prefix.
  Path-scoped plain middleware (`router.use("/x", fn)`) is not supported.

Run `node examples/router/server.js` to try it.

**Middleware order matters for authorization.** Global `app.use(fn)` runs for
all requests even when added after routes. A router captures its middleware
when you declare each route or mount a child. Earlier entries stay unchanged.
Register guards first, including before mounting static files.

## Wildcards (next release)

`app.get("/files/*path", (req, res) => res.text(req.params.path))` captures
the remaining path, including slashes. For `/files/` the value is empty.
`/files` does not match. Use `/*` for an unnamed fallback and read
`req.params["*"]`. A segment starting with `*` is reserved for a terminal
wildcard. Exact and single-segment parameter routes take precedence over
wildcards for the same method. More specific wildcard prefixes win.
Use [static mounts](static-files.md#prefix-mounts-next-release) for files.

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
