# API reference

Orbyte v0.2.1 exports [`createStaticHandler`](static-files.md),
 `createServer` and three [middleware
factories](middleware.md) named `json`, `logger` and `cors`. Other files in
`src/` are internal. See the [quick start](getting-started.md) for a complete app.

## TypeScript

The package includes declarations. In a TypeScript project, use
`module: "NodeNext"` and a `.mts` file or a package with `"type": "module"`.
For Node.js 22, install the compiler and Node types with
`npm install --save-dev typescript @types/node@22`.

```ts
import { createServer, json, type Handler } from "orbyte-server";

const echo: Handler = (req, res) => {
  if (typeof req.body !== "string") return res.empty({ status: 422 });
  res.json({ message: req.body });
};

const app = createServer();
app.post("/echo", json(), echo);
await app.listen(8080);
```

`req.body` has type `unknown` because middleware can replace it. Validate
the value before using it. The types describe the API without adding
runtime validation.

## Application

`createServer(options = {})` creates an unbound app with its own router and
middleware. See [configuration](configuration.md) for every option.

| Call | Result |
| --- | --- |
| `app.get(path, ...handlers)` | Registers GET. The same signature applies to `post`, `put`, `patch`, `delete`, `head` and `options`. |
| `app.use(...handlers)` | Registers global middleware, including for unmatched requests. |
| `app.onError(...handlers)` | Registers error middleware with `(error, req, res, next)`. |
| `app.notFound(render)` | Registers the automatic 404 renderer. |
| `app.errorPage(status, render)` | Registers one renderer for a 400–599 status. See [error handling](error-handling.md). |
| `await app.listen([port], [callback])` | Binds the listener and awaits an optional `callback(address)`. Returns the running server. |
| `await app.close()` | Stops accepting clients and drains the current listener. Safe before startup and after shutdown. |

Registration calls return the app. Supply at least one function per route or
middleware registration. Normal handlers receive `(req, res, next)`. Return
or await asynchronous work. Preparing a reply completes a request. Returning
a value alone leaves the reply missing.

The running server exposes `address` (including `address.address`, `family`
and `port`), a live `activeConnections` count and asynchronous `close()`.
Both `createServer({ port })` and `app.listen(port)` accept integers or decimal
digit strings. The bound port is always a number. Port 0 or `"0"` requests
an OS-assigned port. A second listen while active rejects.
If the startup callback fails, Orbyte closes that listener before rejecting.

## Request

| Field or call | Meaning |
| --- | --- |
| `method`, `version` | HTTP method and effective version `"1.1"` or `"1.0"`. Higher HTTP/1.x minors use 1.1 semantics. Absolute URLs also expose `req.authority`. |
| `target`, `path` | Original target and encoded path without query. `OPTIONS *` uses a null path. |
| `rawQuery`, `query` | Raw query without the first question mark, or null if absent, and a `URLSearchParams` instance. |
| `params`, `route` | Decoded path parameters and matched pattern. Automatic responses have no matched pattern. |
| `allowedMethods()` | Array of methods for this path, including automatic methods. |
| `headers`, `trailers` | Maps of lowercase names to arrays of strings. |
| `get(name)`, `getAll(name)` | First value or undefined, and a copy of all values or an empty array. Names are case insensitive. |
| `is(type)` | Compares Content-Type ignoring case and parameters. |
| `body`, `rawBody` | `body` starts as a Buffer. JSON middleware saves it as `rawBody` when parsing JSON. Otherwise `rawBody` is absent. |
| `close` | True when the client requested closure or the request cap was reached. |
| `signal` | An AbortSignal triggered by handler timeout or socket closure during dispatch. Pass it to cancellable work. |

## Response

Prepare one response. `res.status(code)` selects a final status from 200 to
599. `res.setHeader(name, value)` sets a string header before preparation.
An explicit Content-Type overrides the body helper default. Both return `res`. Inspect `res.statusCode` and `res.prepared` for state.

| Call | Output |
| --- | --- |
| `res.send(value, options)` | String as text, Buffer as binary, undefined as empty, otherwise JSON. |
| `res.text(string, options)`, `res.html(string, options)` | UTF-8 plain text or HTML. Escape untrusted HTML yourself. |
| `res.json(value, options)` | JSON-serializable data encoded as UTF-8. |
| `res.binary(buffer, type, options)` | Buffer with a bare media type, default `application/octet-stream`. |
| `res.empty(options)` | Zero bytes, default status 204. |
| `res.redirect(path, status)` | Local absolute path starting with a single slash. Supports 301, 302 (default), 303, 307 and 308. |
| `res.file(handle, length, headers, offset)` | Fixed-length reply using the selected status (default 200) and optional byte offset (default zero). Transfers ownership of an open file handle after successful preparation. See [static files](static-files.md). |

Optional `options` accepts `status`, `headers` and `close`. An explicit status
overrides the selected status. Buffered bodies default to 200. HEAD suppresses
body bytes. Use an empty reply for 204, 205 and 304. Set `close: true` to end
the connection after the response.

Use a plain object for headers. Values are strings, with arrays allowed for
`Set-Cookie` in the options object. Use the response helper's media type.
Orbyte manages Date, Content-Length, Transfer-Encoding, Trailer, Connection,
Keep-Alive and Upgrade. Duplicate fields across middleware and options fail
except for Vary, which is combined.

Supply `WWW-Authenticate` for 401, `Allow` for 405 and `Proxy-Authenticate`
for 407. Orbyte supplies Allow for automatic 405 responses. A single-range
206 needs `Content-Range`. Multipart byte ranges carry that field in each
part instead. Applications must supply valid challenges, range values and
multipart bodies. Protocol upgrades (101 and 426) are unsupported. Invalid
response preparation throws before writing, so an uncaught error can yield 500.
