# Orbyte release notes

## Unreleased

The following changes are staged for v0.5.0. Publication is pending.

## 0.5.0

**Migration notes** — Rename literal route segments starting with `*` or
replace them with a final wildcard. Set `logConnections: true` if you rely
on peer address logs.

- Document the [cookie lifecycle](docs/cookies.md#try-the-cookie-lifecycle),
  local HTTP testing, HTTPS deployment and session security limits.

- Add TypeScript declarations for request and response cookies, including
  the shared `CookieOptions` type and chainable response methods.

- Add chainable `res.clearCookie()` to expire a cookie at the supplied scope.
  Deletion overrides lifetime options and enforces cookie security prefixes.
- Add chainable `res.cookie()` with independent Set-Cookie fields. Preserve
  manual headers and discard pending cookies on entry to error handling.
  Keep validated attributes isolated from inherited properties.
- Add lazy req.cookies and req.getCookie(name) with a frozen snapshot per request,
  preserving raw header access and isolation across persistent connections.

- Add an internal Set-Cookie serializer with encoded string values, validated
  attributes, millisecond maxAge conversion and security prefix enforcement.
- Add an internal dependency-free Cookie parser with a frozen null-prototype
  result, first-valid duplicate policy and conservative percent decoding.

- Classify static inventory entries with lstat so regular Windows cloud files are
  served while actual symbolic links and junctions remain excluded.

- Add optional header and body deadlines under the overall request timeout.
- Limit simultaneous TCP connections per peer with `maxConnectionsPerIp`.
- Add terminal wildcards and static directory mounts on applications and routers.
  Route segments starting with `*` now indicate wildcards.
- Require `logConnections: true` for peer address logging.
- Log failures reaching custom 500 pages and show exception stacks in the
  development console. Preserve CORS and Vary fields for custom error replies.

## 0.4.0

- Add a public `Router()` export for modular routes, router-level middleware and nested routers, mounted with `app.use(prefix, router)`. See [routing](docs/routing.md#modular-routers).

## 0.3.1

- Honor If-Match and If-Unmodified-Since before cache validation and byte ranges on static GET and HEAD requests.
- Stop dispatching middleware and error handlers after cancellation. Already-running work still requires cooperative cancellation.
- Avoid an extra UTF-8 copy for text, HTML and JSON replies and skip body encoding on HEAD.
- Update the npm homepage, prevent legacy self-redirects and improve website accessibility.

## 0.3.0

- Reject unknown server options and invalid settings at startup. Custom loggers must provide both info and error methods.
- Guard response commits and limit default error logs to safe diagnostics. Use a trusted custom logger for exception details.
- Add optional [onEvent monitoring](docs/configuration.md) and improve route parameter and stream declarations. The new types require TypeScript 5.4 or later.

- Add optional [streaming uploads](docs/api.md#streaming-uploads) and keep buffered requests as the default.
- Respect socket drain, cancel failed response writes and await HTTP cleanup during shutdown.
- Add server event-loop delay to the local benchmark.

- Add [HTTP conformance tests](docs/conformance.md) for twelve protocol areas.
- Return 400 for indeterminate transfer lengths and 501 for unsupported CONNECT tunnels.
- Ignore HTTP/1.0 100-continue and handle later HTTP/1.x minors as 1.1.
- Enforce [required response headers](docs/api.md#response) for 206, 401, 405 and 407.
  Reject 426 because the engine cannot negotiate upgrades.

## 0.2.1

- Accept decimal port strings in `createServer` and `app.listen` while keeping bound ports numeric.
- Match routes by method and normalize percent escape casing.
- Reset failed response headers, respect explicit media types and file status codes,
  accept empty JSON requests and signal closure during graceful shutdown.
- Accept HTTP/1.0 and HTTP(S) absolute targets.
- Add static file hashes, cache validation, single byte ranges and six MIME types.

When upgrading, check routes that overlap across methods. Empty JSON bodies
now leave `req.body` undefined. Reapply required security and CORS headers in
error handlers. Static startup and refresh read each eligible file to hash it.

## 0.2.0

- Accept small chunks up to the decoded upload limit while bounding optional metadata.
- Support HTTP/1.1 `100 Continue` and one leading CRLF before the request line.
- Pass unhandled errors to the server logger while keeping client responses generic.
- Export `createStaticHandler` with a trusted `refresh()` method and declare
  UTF-8 for HTML, CSS and JavaScript assets.

When upgrading, save text assets as UTF-8 and review log redaction. Server
loggers now receive error objects that may contain sensitive details.

## 0.1.1

- Fixed `npm run dev` to start the React playground through Node.js.
- Added TypeScript declarations for all four public exports and a strict
  consumer check for the packaged API. Runtime JavaScript is unchanged.
- Added npm search keywords and a [security reporting policy](SECURITY.md).
- Separated the public quick start, [roadmap](docs/roadmap.md) and
  [design specification](docs/specification.md).

## 0.1.0

This is the first preview of `orbyte-server`. It requires Node.js 22 or newer
and uses ES modules. The public API may change during 0.x development.

### Features

- Serve HTTP/1.1 over TCP or TLS with Orbyte's own parser and response
  serializer. The engine has no runtime dependencies.
- Register routes and middleware with `createServer`. Import `json`, `logger`
  and `cors` from the same package entry point.
- Serve static files, stream responses and customize error pages.
- Configure connection limits, request sizes, timeouts and graceful shutdown.

### Before you deploy

- Handlers have a 30-second deadline by default. Pass `req.signal` to
  cancellable work to handle timeouts and client disconnects during dispatch.
- Serve assets from a trusted, read-only directory. Recreate the static
  handler after replacing files to refresh its inventory.
- Review the [API](docs/api.md) and [configuration](docs/configuration.md).
  Full HTTP/1.1 compliance has not been established.
