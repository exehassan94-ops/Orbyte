# API reference

Orbyte v0.4.0 exports [`createStaticHandler`](static-files.md),
`createServer`, [`Router`](routing.md#modular-routers) and three [middleware
factories](middleware.md) named `json`, `logger` and `cors`. Other files in
`src/` are internal. See the [quick start](getting-started.md) for a complete app.

## TypeScript

The declarations use TypeScript 5.4 or newer for `NoInfer`.
Literal route paths infer read-only parameters even with middleware.
For example, `/items/:id` gives the handler a string at `req.params.id`.
Async iteration over the default binary request stream yields Buffers.
In a TypeScript project, use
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

### Cookie types (unreleased)

Both `req.cookies[name]` and `req.getCookie(name)` return `string | undefined`.
The snapshot is read-only. Check for `undefined` to distinguish a missing
cookie from an empty string. Both response helpers return `this` and accept
the exported [CookieOptions type](cookies.md#cookie-options-and-serialization).
See the [complete cookie example](cookies.md#try-the-cookie-lifecycle).

## Application

`createServer(options = {})` creates an unbound app with its own router and
middleware. See [configuration](configuration.md) for every option.

| Call | Result |
| --- | --- |
| `app.get(path, ...handlers)` | Registers GET. The same signature applies to `post`, `put`, `patch`, `delete`, `head` and `options`. |
| `app.use(...handlers)` | Registers global middleware, including for unmatched requests. |
| `app.use(path, router)` / `app.use(router)` | Mounts a [Router](routing.md#modular-routers) under a prefix. |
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
| `cookies`, `getCookie(name)` (unreleased) | Lazy frozen cookie snapshot and case-sensitive lookup; missing names return undefined. See [request cookies](cookies.md#request-cookies-unreleased). |
| `body`, `rawBody` | By default `body` starts as a Buffer. JSON middleware saves the original bytes as `rawBody`. See [streaming uploads](#streaming-uploads). |
| `close` | True when the client requested closure or the request cap was reached. |
| `signal` | An AbortSignal triggered by handler timeout, disconnect during dispatch or failed response delivery. Pass it to cancellable work. |

## Streaming uploads

Set `streamBodies: true` to run middleware after validated headers. Existing
servers default to buffered requests. In streaming mode, requests with
positive Content-Length or chunked framing expose a single-use Node readable
as `req.stream`. Their `req.body` starts undefined. Unframed or zero-length
requests keep an empty Buffer with no stream.

```js
const app = createServer({ streamBodies: true, limits: { maxBodyBytes: 8388608 } });
app.post("/count", async (req, res) => {
  let bytes = 0;
  if (req.stream) {
    for await (const part of req.stream) bytes += part.length;
  }
  res.json({ bytes });
});
```

Await consumption before returning. Read trailers after the stream ends.
The first read triggers a pending 100 Continue. Returning early with an
incomplete message closes the connection after the reply. The parser
enforces the cumulative limit, including chunked uploads. Treat output as
provisional until successful completion and discard partial work on errors.
Forward `req.signal` to downstream operations. Middleware that uses
`json({ limit })` consumes the stream and retains the raw bytes and parsed
value for accepted JSON. Only one consumer should read the stream.

## Response

Text, HTML and JSON responses are buffered. Orbyte encodes UTF-8 directly
into the outgoing buffer. HEAD computes the byte length without allocating
the body buffer. JSON serialization still creates a string.

Prepare one response. `res.status(code)` selects a final status from 200 to
599. `res.setHeader(name, value)` sets a string header before preparation.
An explicit Content-Type overrides the body helper default. Both return `res`. Inspect `res.statusCode` and `res.prepared` for state.

| Call | Output |
| --- | --- |
| `res.cookie(name, value, options?)` (unreleased) | Append a [response cookie](cookies.md#response-cookies-unreleased) before preparation and return `res`. Each call adds a separate Set-Cookie field. |
| `res.clearCookie(name, options?)` (unreleased) | [Expire a cookie](cookies.md#clearing-cookies-unreleased) at its original path and domain before preparation. Returns `res` and overrides both lifetime options. |
| `res.send(value, options)` | String as text, Buffer as binary, undefined as empty, otherwise JSON. |
| `res.text(string, options)`, `res.html(string, options)` | UTF-8 plain text or HTML. Escape untrusted HTML yourself. |
| `res.json(value, options)` | JSON-serializable data encoded as UTF-8. |
| `res.binary(buffer, type, options)` | Buffer with a bare media type, default `application/octet-stream`. |
| `res.stream(source, options)` | [Streaming response](#streaming-responses) from an async iterable or Node.js Readable. |
| `res.empty(options)` | Zero bytes, default status 204. |
| `res.redirect(path, status)` | Local absolute path starting with a single slash. Supports 301, 302 (default), 303, 307 and 308. |
| `res.file(handle, length, headers, offset)` | Fixed-length reply using the selected status (default 200) and optional byte offset (default zero). Transfers ownership of an open file handle after successful preparation. See [static files](static-files.md). |

Buffered response options accept `status`, `headers` and `close`. An explicit status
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

## Streaming responses

Available since v0.4.0. Use `res.stream` to
produce a response incrementally. This works independently of the
`streamBodies` request option. Set the media type explicitly.

```js
async function* rows() {
  yield "id,name\n";
  yield "1,Orbyte\n";
}

app.get("/report.csv", (_, res) => {
  res.stream(rows(), { headers: { "Content-Type": "text/csv; charset=utf-8" } });
});
```

`res.stream(source, { status, headers, length })` prepares the reply
synchronously and returns `undefined`. Supply a fresh async iterable for
each request. Yield UTF-8 strings, Buffers or Uint8Arrays. Keep chunks
bounded so the writer can apply backpressure. Use `res.empty()` for
statuses that forbid content.

Omit `length` for chunked HTTP/1.1 output or connection-delimited HTTP/1.0
output. If supplied, `length` must equal the exact number of bytes after
encoding. HEAD sends headers without consuming chunks. If the source fails
or the byte count is wrong after headers are sent, Orbyte closes the connection.

Finish consuming any request upload in the handler. Passing the active
request stream directly to `res.stream` is unsupported. The writer starts
after middleware returns, and waits for each write before pulling more data.
The server owns the prepared source and destroys Node Readables on cleanup,
including HEAD.

### Cancelling long-running response work

When Orbyte detects a disconnected client or a stream write timeout, it
aborts `req.signal`, stops pulling chunks and requests iterator cleanup
without waiting for it to finish. **Cancellation is cooperative.** An async
generator's `return()` queues behind a pending `next()`. If the generator is
awaiting an operation that ignores cancellation, that operation can keep
running and holding resources. Its `finally` block may never run if the
operation never settles.

Pass the signal into each cancellable operation. For example, this wait
rejects with `AbortError` on cancellation, allowing the generator to unwind.

```js
import { setTimeout as delay } from "node:timers/promises";

async function* updates(signal) {
  yield "started\n";
  await delay(10_000, undefined, { signal });
  yield "finished\n";
}

app.get("/updates", (req, res) => {
  res.stream(updates(req.signal), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
});
```

The stream's `writeTimeoutMs` also limits the wait for the next chunk.
Choose an interval shorter than that deadline for a live feed. Acquire
resources inside the generator and release them in `finally`. For a client
library without signal support, use its own cancellation or deadline API.
Checking `signal.throwIfAborted()` between operations prevents new work
but cannot interrupt a pending call.
