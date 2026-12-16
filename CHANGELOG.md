# Orbyte release notes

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
