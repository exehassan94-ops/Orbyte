# ORBYTE

Current release **v0.4.0**. [Release notes](https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.4.0)

[![npm version](https://img.shields.io/npm/v/orbyte-server?color=B6F500&labelColor=101211)](https://www.npmjs.com/package/orbyte-server)
[![MIT license](https://img.shields.io/badge/license-MIT-B6F500?labelColor=101211)](https://github.com/exehassan94-ops/Orbyte/blob/main/LICENSE)
[![Tests](https://github.com/exehassan94-ops/Orbyte/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/exehassan94-ops/Orbyte/actions/workflows/tests.yml)

Orbyte is a JavaScript web framework for Node.js with its own HTTP/1.1 server
built on TCP sockets. Created by A. Obaid and published on npm as
[`orbyte-server`](https://www.npmjs.com/package/orbyte-server), it manages
connections, parses requests and writes responses using Node.js `net` and
`tls` with no runtime dependencies.

[Live website](https://orbyte-server.onrender.com/) · [npm](https://www.npmjs.com/package/orbyte-server) · [Developer guides](https://github.com/exehassan94-ops/Orbyte/tree/main/docs) · [Release notes](https://github.com/exehassan94-ops/Orbyte/blob/main/CHANGELOG.md)

## Quick start

Use Node.js 22 or newer with ES modules. Install the latest published preview
in your project directory.

```sh
npm install orbyte-server
```

Save this as `hello.mjs` and run `node hello.mjs`.

```js
import { createServer } from "orbyte-server";

const app = createServer();
app.get("/", (_, res) => res.text("Hello from Orbyte"));
app.get("/users/:id", (req, res) => res.json({ id: req.params.id }));

await app.listen(8080);
process.once("SIGINT", () => app.close());
```

Open [the home page](http://127.0.0.1:8080/) or try
[/users/42](http://127.0.0.1:8080/users/42) for a JSON response.
By default the server listens on the loopback interface.
Starting with v0.2.1, you can also use `await app.listen(process.env.PORT || 8080)`.
Port strings must contain only decimal digits and represent a value from 0 to 65535.

## Routers

```js
import { createServer, Router } from "orbyte-server";

const app = createServer();
const api = Router();
api.get("/users", (_, res) => res.json({ users: [] }));
app.use("/api", api);
```

See the [routing guide](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/routing.md#modular-routers).

## Project architecture

[![Orbyte project architecture diagram](docs/images/orbyte-server-diagram.png)](docs/images/orbyte-server-diagram.png)

[Open the full-size diagram](https://raw.githubusercontent.com/exehassan94-ops/Orbyte/main/docs/images/orbyte-server-diagram.png) · [Read the architecture guide](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/architecture.md)

## Static files

For generated downloads, the development checkout also supports
[`res.stream()`](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md#streaming-responses)
with Node Readables and async generators. This API is unreleased.

Import `createStaticHandler` from `orbyte-server`. Static GET and HEAD requests
honor `If-Match` and `If-Unmodified-Since` before cache and range checks.
See the [static file guide](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/static-files.md)
for serving a trusted directory and refreshing it without restarting.

## TypeScript

Starting with v0.1.1, the package includes declarations for all public
exports. Use ES modules and install `@types/node` for your Node.js version.
See the [typed handler example](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md#typescript).

## Developer guides

| Task | Guide |
| --- | --- |
| Define routes and read requests | [API reference](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md) · [Routing](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/routing.md) |
| Stream uploads and cancel pending work | [Streaming uploads](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md#streaming-uploads) · [Middleware flow](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/middleware.md#flow) |
| Parse JSON, log requests or enable CORS | [Middleware](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/middleware.md) · [JSON endpoint](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/getting-started.md) |
| Configure TLS | [HTTPS](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/https.md) |
| Set limits and handle failures | [Configuration](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/configuration.md) · [Errors](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/error-handling.md) · [Troubleshooting](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/troubleshooting.md) |
| Explore the engine | [Architecture](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/architecture.md) · [Roadmap](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/roadmap.md) |

Orbyte is a preview. APIs may change during 0.x development. Full HTTP/1.1
compliance has not been established. See the [HTTP conformance report](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/conformance.md)
for tested behavior and limits. Review request limits and timeouts before
deployment. [Report security issues privately](https://github.com/exehassan94-ops/Orbyte/blob/main/SECURITY.md).

## Local development

From a [repository checkout](https://github.com/exehassan94-ops/Orbyte),
install the website dependencies, run the tests and start the [local website](http://127.0.0.1:3000/).

```sh
npm --prefix playground ci
npm test
npm run test:package
npm run dev
```

See [installation prerequisites](https://github.com/exehassan94-ops/Orbyte/blob/main/docs/installation.md), the
[website guide](https://github.com/exehassan94-ops/Orbyte/blob/main/playground/README.md) and [contributing guide](https://github.com/exehassan94-ops/Orbyte/blob/main/CONTRIBUTING.md).
[GitHub Actions](https://github.com/exehassan94-ops/Orbyte/actions/workflows/tests.yml)
tests Node.js 22, 24 and 26 on Linux and Windows, plus Node.js 24 on macOS.

## License

[MIT](https://github.com/exehassan94-ops/Orbyte/blob/main/LICENSE) © 2026 A. Obaid. Preserve the copyright, permission notice
and any [required third-party notices](https://github.com/exehassan94-ops/Orbyte/blob/main/CONTRIBUTING.md#dependency-license-review).
