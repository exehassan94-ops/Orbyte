# Server configuration

Pass options to `createServer`. Environment access is opt-in. Precedence
from highest to lowest is the port passed to `listen`, explicit options,
environment values, then defaults. Settings are read when the app is created.

```js
import { createServer } from "orbyte-server";

const app = createServer({
  env: true,
  limits: { maxBodyBytes: 65536 },
  maxRequestsPerConnection: 100,
});
app.get("/", (_, res) => res.text("Ready"));
await app.listen();
process.once("SIGINT", () => app.close());
```

Save as `configured.mjs` in the repository root. Create a local `.env` with
`ORBYTE_PORT=8081` and run `node --env-file=.env configured.mjs`. Open
[port 8081](http://127.0.0.1:8081/). See the [environment template](../.env.example).
Use `env: false` (default) to ignore environment settings or supply an object
such as `env: { ORBYTE_PORT: "8081" }` for isolated tests.

## Listener and limits

Pass plain objects for server, limits and TLS options. Unknown keys now
fail validation. When migrating, pick only documented options from shared
configuration. Keep unrelated application settings outside `createServer`.
The `env` source may contain unrelated environment variables. Supplied
loggers must provide both `info` and `error` functions.

| Option | Environment variable | Default |
| --- | --- | ---: |
| `host` | `ORBYTE_HOST` | `127.0.0.1` |
| `port` | `ORBYTE_PORT` | 8080 |
| `maxConnections` | `ORBYTE_MAX_CONNECTIONS` | 100 |
| `maxConnectionsPerIp` | `ORBYTE_MAX_CONNECTIONS_PER_IP` | 0 |
| `maxRequestsPerConnection` | `ORBYTE_MAX_REQUESTS_PER_CONNECTION` | 0 |
| `idleTimeoutMs` | `ORBYTE_IDLE_TIMEOUT_MS` | 15000 |
| `requestTimeoutMs` | `ORBYTE_REQUEST_TIMEOUT_MS` | 30000 |
| `headerTimeoutMs` | `ORBYTE_HEADER_TIMEOUT_MS` | 0 |
| `bodyTimeoutMs` | `ORBYTE_BODY_TIMEOUT_MS` | 0 |
| `handlerTimeoutMs` | `ORBYTE_HANDLER_TIMEOUT_MS` | 30000 |
| `writeTimeoutMs` | `ORBYTE_WRITE_TIMEOUT_MS` | 30000 |
| `shutdownTimeoutMs` | `ORBYTE_SHUTDOWN_TIMEOUT_MS` | 5000 |
| `limits.maxLineBytes` | `ORBYTE_MAX_LINE_BYTES` | 8192 |
| `limits.maxHeaderBytes` | `ORBYTE_MAX_HEADER_BYTES` | 16384 |
| `limits.maxFields` | `ORBYTE_MAX_FIELDS` | 100 |
| `limits.maxBodyBytes` | `ORBYTE_MAX_BODY_BYTES` | 1048576 |

Ports accept integers or decimal digit strings from 0 to 65535, so you can
use `await app.listen(process.env.PORT || 3000)`. Signs, whitespace and
fractions are rejected. Other numeric options still require integers when
passed directly and unsigned decimal strings in the environment.
The global connection and field limits start at one. `maxConnectionsPerIp`
limits simultaneous TCP sockets per peer, including pending TLS handshakes.
Zero disables this cap. Excess sockets close before dispatch. Behind a proxy
clients share its address. Forwarded headers do not change the count. Line and header limits
include CRLF and start at two bytes. A zero body limit allows only empty
bodies. Orbyte checks declared lengths before middleware and enforces
the decoded limit incrementally for chunked requests.

The idle timer covers waiting for a new request. The request timer covers
the entire incoming message from its first byte. Optional `headerTimeoutMs`
and `bodyTimeoutMs` limit the request line plus headers and the subsequent
upload separately. Fragments never restart a timer. The earliest deadline
wins. For 5 seconds of headers and 60 seconds of upload time, set
`{ headerTimeoutMs: 5000, bodyTimeoutMs: 60000, requestTimeoutMs: 65000 }`.
Streaming handlers also need a suitable handler deadline. Each response write gets
a separate deadline. Zero disables each of these timers or the per-connection
request cap. Shutdown closes idle clients immediately and allows active
clients up to the shutdown timeout. Zero gives them no grace period.
Timers accept up to 2147483647 milliseconds.

The handler timer starts at dispatch and covers middleware and application
handlers together. Expiry aborts `req.signal`, discards pending replies and
returns 503 with connection close. Passing zero disables this timer. Socket
closure during dispatch still signals cancellation. Forward the signal to
asynchronous operations. For example, pass `{ signal: req.signal }` to
`fetch`. Work that ignores cancellation may continue. JavaScript timers
cannot interrupt synchronous work blocking the event loop. Shutdown forces
remaining sockets closed at the deadline, then waits for pending HTTP cleanup
including asynchronous file closes. Disk I/O can extend that wait.

## Resource budgets

The connection cap includes pending TLS handshakes and clients uploading
bodies. Both share that pool. There are no independent upload or handshake
quotas. The initial line, header section and decoded body have separate
limits. Each chunk must fit the remaining body budget. Chunk size lines
and trailer lines allow 8192 bytes each before CRLF. At most 100 trailers
are accepted. Size padding, extensions and trailers share 65536 bytes.

By default the parser buffers bodies before middleware. At the defaults, 100 full
1 MiB requests could hold 100 MiB of payload alone. Allow extra memory for
buffer growth, TLS, headers, JSON, application objects and replies.
One request runs at a time per connection. Orbyte submits at most 64 KiB
per response socket write and waits for completion before the next slice.
Splitting a buffered reply does not renew its write deadline or cap the
size of the application response in memory. Use files for large downloads.

With [streamBodies](api.md#streaming-uploads) enabled, the handler deadline
starts at dispatch after headers. The request deadline remains active until
all body framing has been read. Both apply during streaming. If a handler
pauses reading, that time still counts. JSON middleware buffers accepted
JSON up to its own limit within the server body cap.

## Structured events

Pass `onEvent(event)` to collect metrics without exposing request paths,
headers, payloads, error objects or peer addresses. Events are frozen.
Count `request` at dispatch and `response` after successful delivery to
the socket writer. The latter carries `status` and `durationMs` measured
from dispatch. Parser failures emit `parse-error` with a status. A streaming
failure after dispatch can also emit a response event. Timeouts carry a
phase, and backpressure reports the submitted slice size in bytes.
Connection events report active TCP counts including TLS handshakes.
TLS handshake failures emit `tls-error`. Use a fast nonblocking callback.
Orbyte isolates thrown errors and rejected promises but cannot prevent a
slow synchronous callback from delaying the event loop.

## Other options

- `logConnections: true` enables connect and disconnect logs with peer
  addresses and includes the peer in socket errors. It defaults to false.
  Listener startup, errors and structured events remain independent.
- `logger` defaults to `console`. Supply an object with `info` and `error`
  functions for transport events. Orbyte ignores exceptions and rejected
  promises from these functions. Use a nonblocking sink and monitor it
  separately. [Request logging](middleware.md) is separate.
- `tls` enables [HTTPS](https.md). Omit the option for plain HTTP.
  Certificate paths and handshake settings are supplied explicitly.
