# Static files

Run `node examples/static-files/server.js` from the repository root and open
[the example](http://127.0.0.1:8080/). Try [the SVG](http://127.0.0.1:8080/orbit.svg)
directly. Stop the example with Ctrl+C.

## Serve a directory alongside a route

The static handler is internal to this checkout. Save this as `assets.mjs`
beside `package.json` and run `node assets.mjs`. It uses the example assets
and adds a health endpoint.

```js
import { createServer } from "orbyte-server";
import { createStaticHandler } from "./src/static/static-server.js";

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

## File policy

- Use a trusted, stable directory dedicated to public assets. Keep credentials,
  source code and writable upload directories outside it.
- A trailing slash resolves to `index.html`. Directories have no listing.
  Missing files, forbidden paths, links and files over the configured limit
  normally return 404. Malformed path encoding can produce 400.
- The default limit is 8 MiB. GET reads at most 64 KiB at a time and waits
  for each write. HEAD sends metadata only. The writer closes the handle on
  completion or failure. See [path checks](architecture.md#static-path-resolution).
