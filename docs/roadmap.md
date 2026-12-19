# Orbyte roadmap

The twelve [original phases](specification.md#5-development-roadmap) are complete.
Version 0.3.1 improves static preconditions, cancellation and response memory use.
Version 0.3.0 added opt-in streaming uploads, connection diagnostics and stricter validation.
The first public preview was v0.1.0. Version 0.2.1 added decimal port strings,
HTTP/1.0 support and static file revalidation. See the [changelog](../CHANGELOG.md)
for release details. Full HTTP/1.1 compliance has not been established.

| Phases | Delivered |
| --- | --- |
| 1–4 | Project setup, TCP transport, HTTP/1.1 parsing and serialization |
| 5–7 | Static file streaming, route matching and middleware |
| 8–10 | Server configuration, TLS, request limits and performance checks |
| 11–12 | Developer guides, integration tests and release checks |
| 13 | [HTTP conformance tests](conformance.md) for twelve areas of request and response handling |

Run commands from the repository root.

### Current implementation

Run `npm --prefix playground ci` once, then `npm run dev` to serve
the [React website](http://127.0.0.1:3000/) on Orbyte. Explore the interactive request walkthrough, code examples and
feature roadmap. See the [website guide](../playground/README.md) for setup.

Handlers have a [30-second default deadline](configuration.md) and
receive a cancellation signal. Transport logging failures are isolated.
[Static assets](static-files.md) are inventoried at startup. Refresh
the static handler after deploying changes.

Phase 12 adds [release checks](release.md) for large uploads, package
contents and installation in an isolated consumer project. Run `npm test`
and `npm run test:package` from the checkout.

Phase 10 reduces parser allocations, bounds stalled response writes and adds
an optional keep-alive request cap. Run `npm run benchmark` to compare Orbyte
with a separate Node HTTP process. Add `-- --python` for a Python 3 reference.
See [performance and reliability](architecture.md#performance-and-reliability)
for settings, measurements and limitations.

Phase 9 adds [HTTPS configuration](architecture.md#https), TLS handshake
deadlines and stricter HTTP/1.1 request validation. Run `npm test` with OpenSSL
available on PATH or bundled with Git for Windows. The HTTPS tests generate
temporary localhost certificates without changing system trust.

Phase 8 adds [server configuration and helpers](architecture.md#server-configuration),
custom error pages, request deadlines and idle connection cleanup.
Pass `{ env: true }` to `createServer` to read the settings listed in
[`.env.example`](../.env.example). Explicit options override environment values.
Run `node --test tests/unit/config.test.js tests/integration/features.test.js`
to check these features.

### Middleware

Phase 7 adds [middleware](architecture.md#middleware), including global
and route-specific handlers, error handling, logging, JSON parsing and CORS.
The [router](architecture.md#routing) still works without middleware.

### Middleware example

Run `node examples/middleware/server.js` from the project root. In a second
PowerShell terminal, send a message to the local example.

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8080/messages -ContentType application/json -Body '{"text":"Orbyte"}'
```

The response echoes the text. The example stores no messages. Stop the
server with Ctrl+C before running another example on the same port.

Run `node --test tests/unit/middleware.test.js tests/integration/middleware.test.js`
to check ordering, asynchronous dispatch, errors, built-ins and request isolation.

### Routing example

Run the example from the project root with Node.js 22+.

```sh
node examples/routing/server.js
```

Open http://127.0.0.1:8080/ and follow the links to compare exact and dynamic
routes. The nested route returns both IDs and all repeated tag values.
To try a POST from another PowerShell terminal, run
`curl.exe --data-binary Orbyte http://127.0.0.1:8080/echo`.
The example echoes text without storing it. Stop it with Ctrl+C or append
a port number to the startup command to use a different port.

### Creating a routed server

The package supports self-imports from ES modules inside this repository.
Run this example from a root-level `.mjs` file with Node.js 22+.

```js
import { createServer } from "orbyte-server";

const app = createServer();
app.get("/", (req, res) => res.send("Welcome to Orbyte!"));
app.get("/users/:id", (req, res) => res.json({ id: req.params.id }));
app.post("/users", (req, res) => res.status(201).json({ name: req.body.toString() }));

await app.listen(8080);
process.once("SIGINT", () => app.close());
```

Run `node --test tests/unit/router.test.js tests/integration/routing.test.js`
to check matching and dispatch over TCP.

### Static files example

Phase 5D verified [static file delivery](architecture.md#static-file-delivery)
in the in-app browser and tested concurrent requests and access restrictions.
GET streams files in chunks of up to 64 KiB. HEAD returns metadata without streaming a body.
The default file size limit remains 8 MiB. Configure `maxFileBytes` to serve
larger files.

With Node.js 22+, run the following command from the project root.

```sh
node examples/static-files/server.js
```

Open http://127.0.0.1:8080/ to inspect the content types and byte counts
of the HTML, CSS, JavaScript and SVG in `examples/static-files/public/`.
Append a port number to use another port. Stop the server with Ctrl+C
before starting another example on the same port.

Run `node --test tests/integration/file-stream.test.js` to check streaming
and cleanup, `node --test tests/integration/static-server.test.js` to check delivery
and `node --test tests/security/path-validator.test.js` to check path validation.

### HTTP example

Start the [HTTP server](architecture.md#http-server) from the project
root with Node.js 22+.

```sh
node examples/basic-server/server.js
```

The example serves **Welcome to Orbyte!** at http://127.0.0.1:8080/ and
accepts GET and HEAD. Append a port number to change the port. Stop it
with Ctrl+C before running the echo server on the same port.

Run `node --test tests/integration/curl.test.js` to repeat the curl checks.
The test starts its own server and skips when curl is unavailable.
See the [verification notes](architecture.md#client-verification) for details.

### TCP echo example

Start the example in one terminal from the project root with Node.js 22+.

```sh
node examples/echo-server/server.js
```

In another terminal, run the client and look for `Verified 12 bytes: Hello Orbyte`.

```sh
node examples/echo-server/client.js
```

Both programs default to `127.0.0.1` on port `8080`. To change ports, append
`127.0.0.1 9000` to both commands. The client accepts a quoted message after
the port. Stop the server with Ctrl+C. Use the TCP client for this example
because browsers expect HTTP responses.

With Node.js 22+ and npm, run `npm test` from the project root for a single
test run or `npm run test:watch` to rerun tests as files change. Install the
website dependencies first for the site integration test. The engine itself
remains dependency-free. See the [architecture notes](architecture.md)
for networking fundamentals, design decisions and contribution conventions.
