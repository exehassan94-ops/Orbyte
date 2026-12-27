# Static files

Run `node examples/static-files/server.js` from the repository root and open
[the example](http://127.0.0.1:8080/). Try [the SVG](http://127.0.0.1:8080/orbit.svg)
directly. Stop the example with Ctrl+C.

## Serve a directory alongside a route

Use `orbyte-server` v0.2.0 or later. Save this as `assets.mjs`
beside `package.json` and run `node assets.mjs`. It uses the example assets
and adds a health endpoint.

```js
import { createServer, createStaticHandler } from "orbyte-server";

const serve = await createStaticHandler("./examples/static-files/public", {
  maxFileBytes: 8 * 1024 * 1024,
});
const app = createServer();
app.get("/health", (_, res) => res.text("ok"));
app.use((req, res, next) => {
  if (req.allowedMethods().length || !["GET", "HEAD"].includes(req.method)) {
    return next();
  }
  return serve(req, res);
});
await app.listen();
process.once("SIGINT", () => app.close());
```

Known routes keep their usual method handling. Other GET and HEAD requests
go to the static handler, including its own empty 404 response. To dedicate
the listener to assets, follow the [standalone example](../examples/static-files/server.js).

## Prefix mounts (next release)

To serve files under `/assets/`, replace the middleware block above with
`app.use("/assets", serve)`. On a router use `router.use("/assets", serve)`
after any access guards. This registers a GET wildcard with automatic HEAD
and OPTIONS handling. The trailing slash in `/assets/` selects the index.
The bare `/assets` path remains available for a separate route. Paths are
validated relative to the trusted root. The cache predicate still receives
the full request path.

## File policy

At startup Orbyte scans the public tree and records identities and SHA-256 hashes.
Startup and refresh read every eligible file in bounded chunks. A timestamp
change triggers another hash check, allowing unchanged bytes to stay available. Use a filesystem with stable file identifiers.
New, replaced or modified assets can return 404 until you call
`await serve.refresh()` from trusted deployment code after writes finish.
The handler swaps inventories only after a successful scan. Never expose
refresh as a public endpoint. Save HTML, CSS and JavaScript as UTF-8 because
Orbyte declares that charset without converting file bytes.
The scan needs directory read access and uses memory proportional to the
number of assets. Keep the tree read-only while serving, including during
streams. See [identity checks](architecture.md#static-path-resolution).

- Use a trusted, stable directory dedicated to public assets. Keep credentials,
  source code and writable upload directories outside it.
- A trailing slash resolves to `index.html`. Directories have no listing.
  Missing files, forbidden paths, links and files over the configured limit
  normally return 404. Malformed path encoding can produce 400.
- The default limit is 8 MiB. GET reads at most 64 KiB at a time and waits
  for each write. HEAD sends metadata only. The writer closes the handle on
  completion or failure. See [path checks](architecture.md#static-path-resolution).

An in-place edit or truncation can interrupt a download. If a block fails
verification, Orbyte closes the connection before sending that block.
Clients should discard incomplete responses. To avoid interruptions, publish
assets by atomic replacement and call `refresh()` after the update.

## Caching and downloads

The optional synchronous
`immutable(path, sha256Hex)` predicate receives the request path and the
inventory's lowercase SHA-256 digest. Returning `true` sets
`Cache-Control: public, max-age=31536000, immutable` on 200, 206 and 304
responses. Use this only for public content with permanent versioned URLs.
For example, `immutable: (path, hash) => path === "/assets/" + hash + ".js"`
matches a bundle named with its full digest. Leave HTML and mutable paths
on the default policy.

By default static responses include a strong SHA-256 ETag, Last-Modified and
Cache-Control: no-cache. Clients can store and revalidate files. GET and
HEAD evaluate If-Match using strong comparison or, when absent,
If-Unmodified-Since. Failed preconditions return 412 before cache validation
or range selection. Dates use IMF-fixdate. If-None-Match uses weak
comparison and takes priority over If-Modified-Since.
Matching requests return 304 without a body.

GET supports a single byte range, including suffix and open-ended ranges.
A valid range returns 206 or 416 if unsatisfiable. Malformed and multipart
ranges fall back to the full file. If-Range accepts the current strong ETag.
Set `createStaticHandler(root, { strongLastModified: true })` only if your
publishing process guarantees that different versions at the same URL never
share a modification second, even across deployments. This also accepts an
exact match for the emitted Last-Modified date in IMF-fixdate format.
By default dates are weak and date-based If-Range returns the full file.
