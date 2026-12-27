# Orbyte architecture

Orbyte parses HTTP/1.1 requests and writes buffered or streamed responses over TCP.

The HTTP server coordinates parsing, application dispatch and ordered delivery.
`src/http/reply.js` prepares one response per handler and seals it when the
handler finishes. The HTTP serializer encodes headers. `src/transport/write.js`
writes bytes in bounded chunks and handles socket drain, disconnects and write
deadlines without interpreting HTTP. These modules are internal.

## HTTPS

```js
import { createServer } from "orbyte-server";

const app = createServer({
  port: 8443,
  tls: {
    certFile: process.env.ORBYTE_CERT_FILE,
    keyFile: process.env.ORBYTE_KEY_FILE,
    handshakeTimeoutMs: 10000,
  },
});
app.get("/", (_, res) => res.text("Welcome"));
await app.listen();
```

Set both paths before running this example. Use a PEM certificate chain
(leaf first) and its matching unencrypted PEM private key. Keep the key
outside the repository and static roots, readable only by the service account.
Restart after renewal. Missing files, invalid leaf dates or a mismatched key
reject startup. Omitting `tls` selects plain TCP. Clients must still verify
the hostname and certificate chain. Use a trusted issuer for deployment.

[Node TLS](https://nodejs.org/api/tls.html#tlscreateserveroptions-secureconnectionlistener)
handles the handshake. Orbyte requires TLS 1.3 and advertises only HTTP/1.1
via ALPN. Older clients cannot connect. Pending handshakes count toward the
connection limit and have a separate 10 second default deadline. The same
Orbyte parser, request limits, timeouts and static path checks run on both
transports.

Orbyte closes malformed requests without dispatching subsequent bytes.
It rejects duplicate or conflicting framing fields and `Connection` tokens
that name Host, Content-Length or Transfer-Encoding. The parser ignores one
leading CRLF before each request line. Other invalid line endings fail. Configure any
upstream proxy to reject ambiguous [message framing](https://www.rfc-editor.org/rfc/rfc9112.html#section-6.3)
as well.

## Server configuration

```js
import { createServer, logger } from "orbyte-server";

const app = createServer({
  env: true,
  maxConnections: 100,
  limits: { maxBodyBytes: 1048576 },
});
app.use(logger());
app.get("/", (req, res) => res.text("Welcome"));
app.get("/old", (req, res) => res.redirect("/", 308));
app.notFound((req, res) => res.html("<h1>Page not found</h1>"));
app.errorPage(500, (req, res) => res.text("Request failed"));
await app.listen();
process.once("SIGINT", () => app.close());
```

Environment access defaults to off. Use `env: true` for process.env or pass
an environment object. To load a file, use Node's `--env-file=.env` option
with your script. The [environment template](../.env.example) lists defaults.
Precedence is listen port, explicit options, environment, then defaults.
Numeric environment settings accept unsigned decimal integers.

The HTTP listener waits 15 seconds for the first byte or another request
on a persistent connection (`idleTimeoutMs`). Idle connections close quietly.
Once parsing starts, `requestTimeoutMs` allows 30 seconds for the complete
message, including the body. Optional `headerTimeoutMs` and `bodyTimeoutMs`
add separate phase limits within that cap. Fragments do not extend the deadline. Expiry
sends 408 and closes. Zero disables the corresponding timer. These timers
exclude handler execution and response writes. Shutdown drops idle sockets,
lets active responses finish and enforces `shutdownTimeoutMs` (5000 by default).

### Performance and reliability

`npm run benchmark` measures server event-loop p99 with a 10 ms sampling
interval during the measured batch. The client runs separately. Interpret
these values relative to the sampling interval. Python has no Node histogram.
The default workload uses small GET responses. It does not measure JSON or
upload processing. Parsing and JSON conversion run on the event loop.

Each response write has a 30 second deadline (`writeTimeoutMs`, environment
variable `ORBYTE_WRITE_TIMEOUT_MS`). Zero disables it. The clock restarts for
each file chunk, so a progressing download can take longer. A stalled write
closes the socket and releases the file without sending a second status.
The separate `handlerTimeoutMs` deadline covers request dispatch and
defaults to 30 seconds. Expiry signals cancellation and closes with 503.
Individual disk reads during response streaming have no separate deadline.
For `res.stream`, the write timeout also bounds each wait for the next
nonempty chunk or end of stream. Empty chunks do not reset the deadline.
Subsequent pipelined requests wait until the stream ends. A producer that
blocks synchronously can still prevent timers from running.

Set `maxRequestsPerConnection` or `ORBYTE_MAX_REQUESTS_PER_CONNECTION` to a
positive integer to rotate keep-alive connections. Zero allows unlimited
reuse by default. The final allowed reply signals `Connection: close` and
Orbyte ignores any additional pipelined requests on that socket.

Request-line and header scratch buffers start at up to 256 bytes each and
grow geometrically within the configured limits. The header parser reuses
the longest field's capacity across fields. Counting explicit Buffer.alloc
bytes over 10,000 benchmark requests gave 512 bytes per GET, down from 24,576.
This counts parser buffers only and excludes JavaScript objects and socket memory.

Run `npm run benchmark` from the repository root. The optional
`npm run benchmark -- --python` also requires Python 3 on PATH as `python`
on Windows or `python3` elsewhere. Each reference server runs in its own
process. Only the Node reference imports `node:http`. The same TCP client
warms up each server with 2,000 requests, then sends 10,000 GETs over 16
new loopback connections, one outstanding request per client. It verifies
the status, length and five-byte body. Throughput includes connection setup.
Latency runs from each write to its complete response.

One Windows x64 run with Node 26.15.0 and Python 3.12.10 produced these results.

| Server | Requests/s | p95 latency (ms) |
| --- | ---: | ---: |
| Orbyte before Phase 10 | 15,983 | 2.099 |
| Orbyte after Phase 10 | 22,992 | 2.055 |
| Node HTTP | 50,333 | 0.668 |
| Python http.server | 14,994 | 2.078 |

The baseline was a separate run. Across two final runs Orbyte measured
17,365–22,992 requests/s. Scheduling, client CPU and runtime warm-up
affect results. The references use minimal handlers while Orbyte includes
route dispatch. Repeat measurements locally before drawing conclusions.
TLS, disk throughput and production traffic are outside this benchmark.

### Helpers and error pages

- `req.get(name)` returns the first header value or undefined. `req.getAll(name)`
  returns a copy of all values. `req.is("application/json")` compares the
  Content-Type without parameters. Header names are case insensitive.
- `res.statusCode` reports the selected or prepared status. `res.redirect(path, status)`
  defaults to 302 and accepts local absolute paths and 301, 302, 303, 307 or 308.
- `app.notFound(handler)` registers the 404 page. `app.errorPage(status, handler)`
  customizes automatic routing failures. A 500 page also handles errors
  forwarded through the error middleware before a reply is prepared. Pages
  inherit the status and any Allow header. Explicit replies, parser failures
  and already prepared responses bypass these pages.

## Middleware

```js
import { createServer, cors, json, logger } from "orbyte-server";

const app = createServer();
app.use(logger(), cors({ origins: ["https://app.example"] }));
app.post("/messages", json({ limit: 4096 }), (req, res) => {
  res.json({ received: req.body });
});
app.onError((error, req, res, next) => {
  res.status(500).json({ error: "Request failed" });
});
await app.listen(8080);
```

### Execution and errors

Orbyte resolves the path first so global middleware can read `req.params`
and the registered pattern in `req.route`. Global functions registered with
`app.use(...functions)` run in registration order before route functions,
including for automatic HTTP replies. A route takes its path followed by
one or more functions. The last function usually prepares the response.
Buffered requests finish parsing before middleware. With opt-in streaming,
body errors can occur during consumption. See [streaming uploads](api.md#streaming-uploads).

Use `await next()` to continue and run cleanup in reverse order. To stop,
prepare a response and return. Calling next twice or after a response is
prepared is an error. Orbyte waits for downstream work even when next is
called without await. Use `res.prepared` to check whether a reply exists.
`res.setHeader(name, value)` sets a string field before the reply is prepared.
Repeated Vary values are combined. Other duplicate fields between middleware
and reply options are rejected. Framing headers remain serializer-controlled.

Throw, reject or call `next(error)` to signal failure. An upstream function
can catch a rejection and prepare a reply. Otherwise `app.onError(...handlers)`
runs in order with (error, req, res, next) and a default status of 500.
Use next() to forward the current error or next(error) to replace it.
An unhandled failure or failure after response preparation uses the HTTP
server's empty 500 fallback and closes the connection.

### Built-ins

- `logger({ write })` passes the method and route pattern to a sync or async
  function. It defaults to console.info. Unmatched routes use null. The
  logger omits raw paths, query strings, headers and bodies.
- `json({ limit })` parses UTF-8 application/json and application/*+json
  payloads into `req.body` and keeps the original Buffer in `req.rawBody`.
  Other media types pass through. Zero bytes leave req.body undefined. Malformed JSON returns 400,
  oversized JSON returns 413 and unsupported encodings return 415.
  The default is 1 MiB. This middleware runs after request buffering, so
  configure the server's maxBodyBytes limit separately.
- CORS is off until registered. `cors()` permits any origin without credentials.
  Pass `origins` as a list of exact HTTP or HTTPS origins to restrict sharing.
  Preflight checks the target route's methods and the configured
  `allowedHeaders` list (default Content-Type). Accepted preflights return
  204 and denied ones return 403. Other disallowed origins receive no
  allow-origin header. CORS does not authenticate callers.

## Routing

### Verification

The [routing example](../examples/routing/server.js) registers the dynamic
user path before the exact profile path. The in-app browser rendered the
index and followed `/users/42/posts/7?tag=tcp&tag=http`, returning
`{"id":"42","postId":"7","tags":["tcp","http"]}`. Curl confirmed that
`/users/me` selects the exact handler and reused one connection for four
requests. It also verified POST, HEAD, OPTIONS, 404 and 405 responses.

The routing integration suite holds 16 handlers open together to check
request isolation. A separate pipelined test checks ordered replies across
a missing route and a handler failure, then confirms dispatch stops at 500.
The [benchmark](#performance-and-reliability) exercises a single routed GET.

### Server API

Import `createServer` from `orbyte-server` within this package. The app owns
one router and uses `listenHttp` for parsing, ordered dispatch and writing.
Register handlers with `app.get`, `app.post`, `app.put`, `app.patch`, `app.delete`,
`app.head` and `app.options`. Each accepts a path and a handler and returns
the app. The handler receives the parsed request and reply. `req.params`
contains decoded captures or an empty object. `req.query` is URLSearchParams
and `req.body` starts as a Buffer by default. HEAD fallback preserves `req.method`.

The response methods below also support `res.status(201).json(value)`.
An explicit status in the final helper options takes priority. `res.send`
uses text for strings, binary for Buffers, an empty response for undefined
and JSON for other values. Use `res.html` for markup. Prepare exactly one
reply before the handler completes.

`createServer({ host, port, limits })` accepts the listener settings. By
default the app binds to 127.0.0.1 on port 8080. Await `app.listen()` or
`app.listen(port, callback)`. Port 0 selects an available port. The optional
callback receives the bound address. The returned handle exposes `address`,
`activeConnections` and `close()`. Await `app.close()` before restarting.

### Matching rules

Create a separate `Router` for each route table. This example runs in an ES
module at the project root without opening a socket.

```js
import { Router } from "./src/router/router.js";

const router = new Router();
router.register("GET", "/users", (request, reply) => reply.json([]));
const route = router.match("GET", "/users");
console.log(route.path); // /users
```

`register(method, path, handler)` returns the router for chaining. It accepts
GET, POST, PUT, PATCH, DELETE, HEAD and OPTIONS in uppercase. A second
registration for the same method and path throws and preserves the original.
Paths must start with a slash and exclude query strings and fragments.

Use `router.match(request.method, request.path)` with the parsed request.
Exact paths win within each method. Dynamic patterns such as `/users/:id` match one nonempty
segment per parameter. The first differing literal segment wins over a
parameter, independent of registration order. All matching paths contribute to Allow. Equivalent patterns for one method are rejected. Names begin with
a letter or underscore and may then include digits. Names must be unique.
Case and trailing slashes matter. Hex digits in escapes ignore case. Query values
remain available on `request.query`. A match returns a frozen record with
`method`, `path` and `handler`. A miss returns `null`.

Dynamic matches also include a frozen, null-prototype `params` object. Values
are decoded once after splitting. An encoded slash stays inside the captured
value. Treat values as untrusted. Invalid UTF-8 raises URIError in `match`.

`resolve(method, path)` adds HTTP policy. It returns a matched record or
an automatic response with a status and optional headers. Explicit HEAD
and OPTIONS handlers take priority. HEAD otherwise uses GET. Automatic
OPTIONS returns 204 with Allow. For OPTIONS * the parser supplies a null
path and Allow covers all registered methods plus implicit methods.
A missing resource returns 404. A supported but disallowed method returns
405 with Allow. Unimplemented methods return 501. Decoding errors during
parameter extraction produce 400. See [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5.6).

## Static file delivery

Create a handler once at startup. For example, from the repository root
in an ES module, serve only the example's public directory.

```js
import { listenHttp } from "./src/http/http-server.js";
import { createStaticHandler } from "./src/static/static-server.js";

const onRequest = await createStaticHandler("./examples/static-files/public", {
  maxFileBytes: 8 * 1024 * 1024,
});
const server = await listenHttp({ port: 8080, onRequest });
process.once("SIGINT", () => server.close());
```

GET and HEAD use the parsed path without the query. A trailing slash selects
`index.html` through the same path resolver. A directory without a trailing
slash returns 404. There are no directory listings or redirects. Missing,
blocked and oversized files return an empty 404. Malformed path encoding
returns 400. Other methods return 405 with an Allow header.

`mimeType(filename)` in `src/static/mime-types.js` uses the final extension
case-insensitively and defaults to `application/octet-stream`. Successful
responses set `X-Content-Type-Options: nosniff`. Everything in the root that
passes the resolver can be served, including files with unknown extensions.
Keep source code, credentials and untrusted uploads outside the public tree.

The handler checks the open file's type, link count and size. The default
limit is 8 MiB per file. The internal call `reply.file(handle, length, headers, offset)`
transfers ownership of the checked handle to the HTTP writer. It expects an
already opened file and a trusted length. Use the static handler to resolve
URL paths. HEAD skips streaming the payload.

For GET, the writer sends the headers first and reuses a buffer of up to
64 KiB. Each read waits for the prior socket write callback. This keeps a
slow client from queuing a whole file and preserves pipelined response order.
Socket buffers and other connection state consume additional memory.

The writer stops at the length recorded when the file was opened, even if
the file grows. If the file ends early, the connection closes because the
headers have already been sent. The writer releases the handle on completion,
handler failure, read or write failure, and disconnect.

## Static path resolution

Call `await createPathResolver(root)` from `src/security/path-validator.js`
once with a trusted, existing directory dedicated to public assets. The
configured directory's canonical location becomes the root. Pass the returned
function the original `request.path` from Orbyte, before any URL decoding or
normalization. Keep the query separate.

The result of `await resolvePath(request.path)` is an internal object with
an absolute `path` and a `kind` of `file` or `directory`. A directory result
does not list entries or select an index. Never expose local paths to clients.
The static handler opens the resolved file and closes it after reading.

The resolver decodes each component once and limits nesting to 64 components.
It rejects dot-prefixed names, empty interior components, encoded separators,
residual percent escapes, controls, reserved Windows names and ambiguous
trailing dots or spaces. It checks each component for links, excludes
multiply linked files and special files, and compares the canonical path
with the validated components. See [Windows naming rules](https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file).

Request failures use `StaticPathError` with code `INVALID_PATH`, `PATH_TOO_DEEP`,
`PATH_FORBIDDEN`, `NOT_FOUND` or `FILESYSTEM_ERROR`. Configuration failures
occur when creating the resolver and should stop static server setup.

The static handler inventories regular files during trusted initialization.
After opening a path it compares the handle's device, file identifier,
creation, change and modification timestamps and size with the inventory.
A change to ctime or mtime alone triggers a SHA-256 comparison against
the startup digest. Different content or file identity results in 404.
The scan also records a SHA-256 digest per 64 KiB block. Each open static
transfer keeps its original inventory across refreshes. The writer verifies
the buffered block before sending any of it, including for partial ranges.
Keep the root and ancestors protected from untrusted writes.

## HTTP server

```js
import { listenHttp } from "./src/http/http-server.js";

const server = await listenHttp({
  port: 8080,
  onRequest(request, reply) {
    reply.json({ path: request.path });
  },
});
process.once("SIGINT", () => server.close());
```

`listenHttp` accepts the same transport and parser options as `listenRequests`.
Call one of `reply.text`, `reply.html`, `reply.json`, `reply.binary` or
`reply.empty` exactly once before the handler resolves. These methods use
the response helper arguments below and prepare one final response.
The server supplies the original method for HEAD handling. Either peer can
request closure with Connection: close or the handler option `close: true`.

Each socket awaits the handler and the write callback before dispatching the
next request. This keeps replies ordered and limits pending writes to one.
The HTTP transport keeps its writable side open after client EOF so a delayed
reply can finish. The standard response helpers buffer the complete response.
Static files use the streaming path described above.

Malformed requests get an empty 400 response by default. Specific failures
can produce 413, 414, 431, 501 or 505. Handler exceptions and missing or
duplicate replies produce an empty 500. The server closes after these errors.
For `Expect: 100-continue`, the listener sends 100 after validating framing
and declared size if a body is pending and no body bytes have arrived.
In streaming mode it waits for the first read so middleware can reject early.
Other expectations receive 417. The request deadline continues to run.

### HTTP connection states

TCP tracks sockets before the TLS handshake. HTTP tracking starts when
the transport hands over a usable socket. A peer reset can close any state.

| State | Next step and cleanup |
| --- | --- |
| connected | Enter idle, or close if shutdown has started. |
| idle | Await first bytes or keep-alive reuse. Idle expiry and shutdown close quietly. |
| headers | First byte starts the absolute request timer. A complete request goes to processing. An incomplete body enters body. |
| body | Start the optional body timer and keep the total deadline across fragments and interim 100 responses. A complete body enters processing. |
| processing | Retire the read timer. Run one handler with its own deadline and disconnect signal. |
| writing | Retire read timers even on parse errors. Each write has its own deadline. Failure closes the socket. Success permits the next buffered request, idle or closing. |
| closing | Stop dispatch and clear read timers. Flush any final reply if possible. Shutdown bounds the wait. |
| closed | Remove tracking and timers. No transition can restart work. |

Read expiry attempts one 408 and closes. Incomplete input at EOF gets a
final error when possible. A client finishing its send side after a complete
request can still read the response. Application work must honor cancellation.

## Client verification

For the static example, the in-app browser rendered the stylesheet and SVG.
The JavaScript table showed the MIME type and byte count for all four assets
on initial load and after clicking **Check headers again**. The reported sizes
matched the files on disk.

The static integration suite runs 16 concurrent GET and HEAD requests against
those assets and checks each response against its file. Separate temporary
fixtures verify that missing files, dotfiles, traversal attempts, directories
without indexes and linked indexes return empty 404 responses for both methods.
These checks assume the trusted directory described under static path resolution.

The in-app browser rendered the basic example's “Welcome to Orbyte!” heading.
On Windows, curl 8.21.0 received two 200 HTML responses over one connection.
The basic example rejected POST with 405 and advertised GET and HEAD in Allow.

The curl integration test uses a separate loopback server on an assigned port.
It checks HTML, connection reuse, HEAD metadata, a 201 JSON response to POST,
and a 400 response with connection closure for a missing Host. The test runs
with `npm test` when curl is installed. Raw TCP tests cover message boundaries
and pipelining. These checks cover selected HTTP/1.1 behaviors only.

## Response helpers

Each helper returns a complete HTTP/1.1 response Buffer. The helper prepares
the body and selects Content-Type. The shared serializer calculates byte
lengths and applies status and HEAD rules.

```js
import { text, html, json, binary, empty } from "./src/http/response.js";

const greeting = text("Welcome to Orbyte!");
const page = html("<h1>Orbyte</h1>");
const created = json({ id: 42 }, { status: 201, headers: { Location: "/items/42" } });
const download = binary(Buffer.from([0, 255]), "application/octet-stream");
const noContent = empty();
console.log(greeting.toString());
```

Pass an optional final object with `status`, `headers`, `method` and `close`.
For example, `text("Hello", { method: "HEAD" })` advertises five bytes and
omits the body. Use res.setHeader("Content-Type", value) to override the default
before calling a body helper.

- `text` and `html` encode strings as UTF-8. HTML markup is passed through
  unchanged. Escape untrusted values before inserting them into markup.
- `json` uses JSON.stringify and UTF-8. It throws for circular structures
  and top-level values such as undefined that produce no JSON.
- `binary(buffer, type, options)` accepts a Buffer and a bare media type
  such as `image/png`. Omit the type or pass undefined for `application/octet-stream`.
- `empty(options)` defaults to 204 without Content-Type. The other helpers
  default to 200.

## Response serializer

Call `serializeResponse` from an ES module in the project root to produce a
Buffer containing the status line, headers, blank line and optional body.

```js
import { serializeResponse } from "./src/http/serializer.js";

const wire = serializeResponse({
  status: 200,
  headers: { "Content-Type": "text/plain; charset=utf-8" },
  body: Buffer.from("Welcome to Orbyte!"),
});
console.log(wire.toString());
```

The default response is 200 with an empty body. Supply a plain object of
ASCII string fields. Set-Cookie also accepts an array of strings. Header
names are unique ignoring case. Orbyte generates Date and Content-Length.
Use `close: true` to emit Connection: close. This flag only changes the bytes.
Callers cannot override those fields or set Transfer-Encoding, Trailer,
Keep-Alive or Upgrade. The static writer calls `serializeHead` with the file
length to apply the same rules without constructing a complete body Buffer.

Pass `method: "HEAD"` with the equivalent GET body to advertise its byte
length while omitting the payload. Informational responses, 204 and 304
omit Content-Length. Status 205 emits length zero. All require an empty body.
Status 101, 426 and successful CONNECT responses are unsupported. See the
[response API](api.md#response) for status-specific fields. Unknown integer
statuses within 100–599 use an empty reason phrase. See
[RFC 9112 status lines](https://www.rfc-editor.org/rfc/rfc9112.html#section-4)
and [RFC 9110 Content-Length](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.6).

## From sockets to HTTP

The operating system handles TCP delivery and ordering. Orbyte uses
`node:net` to listen on a host and port. Each accepted connection gives
Orbyte a socket, a two-way stream of bytes. An echo server and a separate TCP
client will test reads, writes and connection cleanup before HTTP is introduced.

TCP preserves byte order without preserving the boundaries between writes.
For example, the header terminator `\r\n\r\n` can arrive across two reads.
A single read can also contain a complete request and part of the next one.
The parser must retain unfinished bytes for that connection and consume only
the bytes belonging to the current message.

## TCP transport API

Import `listenTcp` from `src/transport/tcp-server.js`. Await
`listenTcp({ onConnection })` to start a listener. A bind failure rejects the
promise. The required callback receives a connected `net.Socket` and owns the
stream processing. Throws or rejections from that callback close the affected
socket. Handle later event callback errors at their source.

The example pipes the socket back to itself so slow readers apply backpressure.
The client finishes writing and compares the reply byte by byte until EOF.
Echo behavior lives entirely in the example.

| Option | Default | Purpose |
| --- | --- | --- |
| host | 127.0.0.1 | Bind locally by default |
| port | 8080 | Use 0 for an OS-assigned port |
| maxConnections | 100 | Limit concurrent sockets |
| shutdownTimeoutMs | 5000 | Time allowed for existing clients to finish |
| logger | console | Provide info and error methods for lifecycle logging |

The result exposes `address` (including the assigned port), `activeConnections`
and `close()`. Awaiting `close()` stops new accepts and waits for socket cleanup.
At the deadline, remaining sockets are destroyed and unfinished writes may be lost.
Repeated calls share the same shutdown promise.

## Request listener

Use the receive-only listener from an ES module in the project root.

```js
import { listenRequests } from "./src/http/request-listener.js";

const server = await listenRequests({
  port: 8080,
  limits: { maxBodyBytes: 1024 * 1024 },
  onRequest(request) {
    console.log(request.method, request.body.length);
  },
});
process.once("SIGINT", () => server.close());
```

`listenRequests` takes the TCP options above, replacing `onConnection` with
`onRequest`. The optional `limits` object accepts `maxLineBytes`, `maxHeaderBytes`,
`maxFields` and `maxBodyBytes`. Each connection gets its own parser. Handlers
run in order on that connection and can be asynchronous. A close token in
Connection ends dispatch after the current request. Malformed input ends
the affected connection. No HTTP response or error status is sent yet.

For direct use, create one `RequestParser` from `src/http/parser/request-parser.js`
per stream. Pass limits directly to its constructor. Call `push(buffer)` until
it returns `{ request, remainder }` instead of `null`. Feed nonempty remainders
back before reading more bytes unless `request.close` is true. Call `end()`
at EOF. A `RequestParseError` retains the stage error as `cause` and exposes
its `code`. Discard that parser and any unconsumed bytes after an error.

The request contains `method`, `target`, `path`, `version`, `rawQuery`, `query`,
`headers`, `body`, `trailers` and `close`. The original query is preserved in
`rawQuery`. The decoded `URLSearchParams` view treats plus as space and retains
repeated keys via `request.query.getAll("id")`. Headers and trailers remain
separate Maps. The default body is a Buffer. Streaming requests expose
`req.stream` instead when the declared framing requires further reading.

## Request-line parser

Create one `RequestLineParser` from `src/http/parser/request-line.js` per request
line. Feed it raw Buffers with `push(chunk)`. It scans each incoming byte once
until CRLF and copies partial input into a bounded buffer. The default
`maxLineBytes` is 8192 including CRLF. A line that cannot fit fails immediately.

```js
import { RequestLineParser } from "./src/http/parser/request-line.js";

const parser = new RequestLineParser();
parser.push(Buffer.from("GET /users?id=42 HTTP/1.1\r")); // null, waiting for LF
const result = parser.push(Buffer.from("\nHost: localhost\r\n"));
// result.path is "/users", result.query is "id=42".
// result.remainder contains the untouched Host header bytes.
```

The result also includes the case-sensitive `method`, original `target` and
`version` ("1.1" or "1.0"). The raw query preserves duplicate keys and percent escapes.
An absent query is `null`. The remainder shares the final input buffer.
Pass it to the header parser before reading more bytes. Only begin a
new request line once the entire previous message has been consumed.

Call `end()` at EOF to detect truncation. An empty stream closes cleanly.
Malformed, unsupported or oversized input throws `RequestLineError` with a
`code`. Discard the parser after a result or error.

Orbyte requires single spaces, CRLF, an HTTP/1.x version and a method matching the
[RFC 9110 token grammar](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.6.2).
It supports origin-form paths and `OPTIONS *` (null path and query).
HTTP and HTTPS absolute targets supply the effective Host. Orbyte preserves
the raw target and routes on its path. CONNECT with a valid host and port
gets 501. Malformed CONNECT targets get 400. Higher HTTP/1.x minor versions
use HTTP/1.1 semantics. HTTP/1.0 closes after one response, rejects
Transfer-Encoding and ignores the 100-continue expectation.
During shutdown, unsent responses include Connection: close. See
[RFC 9112 section 3](https://www.rfc-editor.org/rfc/rfc9112.html#section-3)
for the full request-line rules.

## Header parser

After a successful request line, create one `HeaderParser` from
`src/http/parser/header-parser.js`. Start with `parser.push(result.remainder)`
using a fresh header parser and the request-line result. Feed subsequent
Buffers while the return value is `null`. At the empty CRLF line the parser
returns `{ headers, remainder }`. The remainder shares the last input buffer
and may hold body bytes or another request. Pass it to the body parser first.

Use `headers.get("host")?.[0]` to read the host. This Map uses lowercase names
and arrays of Latin-1 strings in arrival order for each name. It removes only
leading and trailing spaces and tabs. It rejects folded lines and whitespace
before the colon. Each line counts toward `maxFields` (default 100).
`maxHeaderBytes` (default 16384) includes all header CRLFs and the final blank
line, excluding the request line and any trailing bytes.

HTTP/1.1 requires one valid Host. HTTP/1.0 allows omission. It accepts a restricted set of
ASCII names, IPv4 and bracketed IPv6, with an optional one-to-five-digit port
up to 65535. This checks syntax only. Repeated Content-Length or Transfer-Encoding
fields and combinations of the two are rejected. Content-Length remains a
decimal string until the body parser checks its size. Only a single chunked
transfer coding is decoded. Requests without a final chunked coding when
Transfer-Encoding is present get 400 and close. An unsupported coding
such as gzip followed by chunked gets 501.

At EOF call `end()` to detect incomplete headers. Discard the parser after a
result or a `HeaderError`. Its `code` identifies the failure.
See [RFC 9112 sections 3 and 5](https://www.rfc-editor.org/rfc/rfc9112.html#section-5)
and [RFC 9110 field values](https://www.rfc-editor.org/rfc/rfc9110.html#section-5.5).

## Body parser

Create one `BodyParser` per completed header section. Pass the lowercase
header Map from `HeaderParser` and immediately push its remainder, even when
empty. Without Transfer-Encoding, an absent or zero Content-Length means
the request ends at the headers. See [RFC 9112 section 6.3](https://www.rfc-editor.org/rfc/rfc9112.html#section-6.3).

```js
import { HeaderParser } from "./src/http/parser/header-parser.js";
import { BodyParser } from "./src/http/parser/body-parser.js";

const section = new HeaderParser().push(
  Buffer.from("Host: localhost\r\nContent-Length: 5\r\n\r\nhe")
);
const parser = new BodyParser(section.headers, { maxBodyBytes: 1024 });
parser.push(section.remainder); // null
const { body, remainder } = parser.push(Buffer.from("lloGET /"));
// body contains "hello" and remainder contains "GET /".
```

Keep pushing Buffers while the result is `null`. The parser counts bytes,
copies the body into its own Buffer and returns a view of the unused input.
The default `maxBodyBytes` is 1 MiB per request. Oversized declarations fail
before buffering. Memory grows with received data up to the declared length.
The full body stays in memory. No text or JSON decoding occurs.

Call `end()` at EOF. Truncation raises `BodyError` with code `INCOMPLETE_BODY`.
Discard the parser after a result or error.

### Chunked bodies

With `Transfer-Encoding: chunked`, the same `BodyParser` decodes hexadecimal
chunk sizes and copies exactly that many data bytes per chunk. It validates
extension syntax and ignores extension values. Completion requires a zero
chunk and the blank line ending the trailer section.

```js
import { BodyParser } from "./src/http/parser/body-parser.js";

const parser = new BodyParser(new Map([["transfer-encoding", ["chunked"]]]));
parser.push(Buffer.from("5\r\nHello\r\n")); // null
const result = parser.push(Buffer.from("6\r\n World\r\n0\r\nX-Note: done\r\n\r\n"));
// result.body.toString() is "Hello World"
// result.trailers.get("x-note") is ["done"]
```

The chunked result includes a separate `trailers` Map. Never merge these
values into the request headers. The decoder rejects fields such as Host,
Content-Length and Transfer-Encoding in trailers. Other transfer codings
and combinations with Content-Length are unsupported.

`maxBodyBytes` applies to the total decoded payload. Orbyte also limits
optional size padding, extensions and trailer fields to 64 KiB combined.
Mandatory hexadecimal digits and chunk delimiters are bounded by payload
size because each non-final chunk carries at least one byte. Each size or
trailer line allows 8192 bytes before CRLF. At most 100 trailer fields are accepted.
See [RFC 9112 section 7.1](https://www.rfc-editor.org/rfc/rfc9112.html#section-7.1).

## Layer responsibilities

| Layer | Responsibility |
| --- | --- |
| Core | Coordinate configuration, startup, request dispatch and graceful shutdown. |
| Transport | Own the listener and live sockets, handle errors, limit connections, respect backpressure and release resources. |
| HTTP parser | Track framing per connection, validate headers and body lengths, enforce byte limits and reject ambiguous messages. |
| HTTP serializer | Encode the status line, headers and body into bytes, accounting for the encoded body length and connection policy. |
| Application | Match routes, run middleware and handlers, and serve files within a configured root. |

Keep HTTP parsing independent of socket I/O so tests can feed the same bytes
in different fragments. The transport handles writes and the HTTP layer decides
when a message is complete. For TLS, use `node:tls` with the same HTTP layer.
Orbyte must implement its own parser, serializer and request handling. Express,
Fastify, other server frameworks, `node:http` and `node:https` cannot supply the engine.

Use RFC 9110 for HTTP semantics and RFC 9112 for HTTP/1.1 message syntax and framing.
Introduce limits and error handling alongside each feature.

## Development conventions

- Use ES modules, explicit relative import extensions, two-space indentation,
  kebab-case filenames, camelCase functions and variables, and PascalCase classes.
- Add directories as functionality lands. Document public APIs with working examples.
- Use `node:test` and `node:assert/strict`. Run `npm test` before committing.
  The foundation tests cover package configuration only.
- Test both success and failure paths. For TCP tests, bind to loopback on an
  OS-assigned port, use a separate client and close all sockets and listeners.
  For HTTP tests, include fragmented input, consecutive requests and malformed framing.
- Keep changes focused on one milestone. Use short imperative commit subjects,
  such as `Add TCP echo tests`. Track the npm lockfile and keep secrets out of Git.
