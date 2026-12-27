# Middleware

Run `node examples/middleware/server.js` for a [working JSON endpoint](../examples/middleware/server.js).
For a custom stack, place this code before `app.listen` in the quick start,
extending its import to include `cors` and `logger`.

```js
app.use(logger(), cors({ origins: ["https://app.example"] }));

async function label(req, res, next) {
  res.setHeader("X-Service", "catalog");
  await next();
}

app.post("/items", label, json({ limit: 2048 }), (req, res) => {
  if (!req.is("application/json")) return res.empty({ status: 415 });
  if (typeof req.body?.name !== "string") return res.empty({ status: 422 });
  res.status(201).json({ name: req.body.name });
});
```

## Flow

Routing identifies the pattern first. Global functions run in registration
order, even for automatic responses. Route functions follow. A function can
prepare a response and return, or call `next()` once. Use `await next()` to
observe downstream completion or catch errors. Work after the await runs in
reverse order. Set headers before the reply is prepared. Downstream completion
does not guarantee the client has received bytes.

After a timeout or disconnect aborts `req.signal`, Orbyte stops dispatching
new middleware, routes and error handlers. A pending handler that calls
`next()` after cancellation receives a rejection with the abort reason.
Pass the signal to cancellable I/O. Already running work must cooperate
and completed side effects cannot be undone.

## Router middleware

`router.use(fn)` middleware runs after global `app.use` middleware and before the
route handlers of routes declared after it. Put authorization before routes
and child mounts. Global `app.use(fn)` also covers previously declared routes. See [modular routers](routing.md#modular-routers).

## Built-ins

- `logger({ write })` calls a sync or async writer with `{ method, route }`.
  The default is `console.info`. The route is a pattern or null. Raw paths,
  query strings, headers and bodies stay out of this log.
- `json({ limit })` parses UTF-8 `application/json` and `application/*+json`.
  It preserves `req.rawBody`. Zero bytes leave `req.body` undefined.
  Whitespace alone returns 400. Other media types pass through unchanged.
  The default is 1 MiB. Set [maxBodyBytes](configuration.md) separately
  to bound all bodies. With [streaming](api.md#streaming-uploads), JSON
  middleware checks the declared length before reading and counts decoded
  bytes while consuming. Place it before any other reader of that stream.
- `cors({ origins, allowedHeaders })` enables cross-origin sharing without
  credentials. Defaults are `"*"` and `["Content-Type"]`. Supply an array
  of exact HTTP or HTTPS origins without trailing slashes to restrict it.
  Preflight checks the route methods and allowed headers, returning 204 or
  403. Other disallowed origins get no allow-origin header. Enforce access
  permissions in application code.

Throw or use `next(error)` to enter [error handling](error-handling.md).
