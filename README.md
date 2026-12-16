# ORBYTE

[![npm version](https://img.shields.io/npm/v/orbyte-server?color=B6F500&labelColor=101211)](https://www.npmjs.com/package/orbyte-server)
[![MIT license](https://img.shields.io/badge/license-MIT-B6F500?labelColor=101211)](https://github.com/exehassan94-ops/Orbyte/blob/main/LICENSE)
[![Tests](https://github.com/exehassan94-ops/Orbyte/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/exehassan94-ops/Orbyte/actions/workflows/tests.yml)

## A Web Server Engine Built From Scratch

> Build the web server, understand the internet, and give developers control over every layer.

**[Visit the live Orbyte website](https://orbyte-qs8g.onrender.com/)** · Hosted on Orbyte itself. The first visit after inactivity may take about a minute.

**Project name:** Orbyte  
**npm package:** [orbyte-server](https://www.npmjs.com/package/orbyte-server)
**Language:** JavaScript (ES Modules)  
**Runtime:** Node.js 22+  
**Core networking:** Node.js `net` and `tls` modules  
**Primary protocol:** HTTP/1.1  
**Project type:** Independent HTTP server and lightweight web framework

## License

Copyright (c) 2026 A. Obaid

Orbyte is licensed under the [MIT License](LICENSE). Include the copyright
and permission notices in all copies or substantial portions of the software.
Preserve any required third-party notices when redistributing their material.
See [dependency review](CONTRIBUTING.md#dependency-license-review).

## Install the 0.1.0 preview

Use Node.js 22 or newer. The API may change during 0.x development.

```sh
npm install orbyte-server@0.1.0
```

Save this as `hello.mjs` and run `node hello.mjs`. Open
[localhost on port 8080](http://127.0.0.1:8080/) to see the response.

```js
import { createServer } from "orbyte-server";

const app = createServer();
app.get("/", (_, res) => res.text("Hello from Orbyte"));
await app.listen(8080);
```

## Developer guides

Orbyte is open source on [GitHub](https://github.com/exehassan94-ops/Orbyte).
Clone the repository to run the examples and tests.
If you're reading this from a package archive, open the
[online guides](https://github.com/exehassan94-ops/Orbyte/tree/main/docs)
and [release notes](https://github.com/exehassan94-ops/Orbyte/blob/main/CHANGELOG.md)
on GitHub. The relative links below assume a repository checkout.

| Goal | Guides |
| --- | --- |
| Run your first server | [Installation](docs/installation.md) · [Quick start](docs/getting-started.md) |
| Build an application | [API reference](docs/api.md) · [Routing](docs/routing.md) · [Middleware](docs/middleware.md) |
| Serve content | [Static files](docs/static-files.md) · [HTTPS](docs/https.md) |
| Manage a server | [Configuration](docs/configuration.md) · [Error handling](docs/error-handling.md) · [Troubleshooting](docs/troubleshooting.md) |
| Work on Orbyte | [Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) |

### Current implementation

Run `npm --prefix playground ci` once, then `node playground/server.js` to serve
the [React website](http://127.0.0.1:3000/) on Orbyte. Explore the interactive request walkthrough, code examples and
feature roadmap. See the [website guide](playground/README.md) for setup.

Handlers have a [30-second default deadline](docs/configuration.md) and
receive a cancellation signal. Transport logging failures are isolated.
[Static assets](docs/static-files.md) are inventoried at startup. Recreate
the static handler after deploying changes.

Phase 12 adds [release checks](docs/release.md) for large uploads, package
contents and installation in an isolated consumer project. Run `npm test`
and `npm run test:package` from the checkout.

Phase 10 reduces parser allocations, bounds stalled response writes and adds
an optional keep-alive request cap. Run `npm run benchmark` to compare Orbyte
with a separate Node HTTP process. Add `-- --python` for a Python 3 reference.
See [performance and reliability](docs/architecture.md#performance-and-reliability)
for settings, measurements and limitations.

Phase 9 adds [HTTPS configuration](docs/architecture.md#https), TLS handshake
deadlines and stricter HTTP/1.1 request validation. Run `npm test` with OpenSSL
available on PATH or bundled with Git for Windows. The HTTPS tests generate
temporary localhost certificates without changing system trust.

Phase 8 adds [server configuration and helpers](docs/architecture.md#server-configuration),
custom error pages, request deadlines and idle connection cleanup.
Pass `{ env: true }` to `createServer` to read the settings listed in
[`.env.example`](.env.example). Explicit options override environment values.
Run `node --test tests/unit/config.test.js tests/integration/features.test.js`
to check these features.

### Middleware

Phase 7 adds [middleware](docs/architecture.md#middleware), including global
and route-specific handlers, error handling, logging, JSON parsing and CORS.
The [router](docs/architecture.md#routing) still works without middleware.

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

Phase 5D verified [static file delivery](docs/architecture.md#static-file-delivery)
in the in-app browser and tested concurrent requests and access restrictions.
GET streams files in chunks of up to 64 KiB. HEAD returns metadata without reading file contents.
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

Start the [HTTP server](docs/architecture.md#http-server) from the project
root with Node.js 22+.

```sh
node examples/basic-server/server.js
```

The example serves **Welcome to Orbyte!** at http://127.0.0.1:8080/ and
accepts GET and HEAD. Append a port number to change the port. Stop it
with Ctrl+C before running the echo server on the same port.

Run `node --test tests/integration/curl.test.js` to repeat the curl checks.
The test starts its own server and skips when curl is unavailable.
See the [verification notes](docs/architecture.md#client-verification) for details.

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
remains dependency-free. See the [architecture notes](docs/architecture.md)
for networking fundamentals, design decisions and contribution conventions.

---

# 1. PROJECT OVERVIEW

Orbyte is an independent web server implementation built from scratch using JavaScript and Node.js.

The primary objective is to understand and implement the underlying technologies that power modern web servers.

Unlike projects that simply wrap Express.js, Fastify, or Node.js's built-in HTTP server, Orbyte will implement its own:

- TCP connection management.
- HTTP request parser.
- HTTP response engine.
- HTTP message handling.
- Routing engine.
- Middleware system.
- Request and response abstractions.
- Static file server.
- Error handling.
- Server lifecycle management.

Eventually, Orbyte should offer a developer experience inspired by Express.js while maintaining its own networking and HTTP implementation.

This is an educational systems-programming project that should evolve into a genuinely usable server framework.

**Important:** Do not sacrifice correctness, security, maintainability, or HTTP standards compliance just to make the project appear feature-rich.

# 2. CORE DEVELOPMENT RULES

These instructions are mandatory.

## Rule 1: Never build everything at once

This project MUST be developed incrementally.

Do not attempt to implement the complete project in one response or one coding session.

Follow the development roadmap in this README.

For every phase:

1. Inspect the existing project.
2. Understand the current implementation.
3. Identify what needs to be developed.
4. Explain the implementation plan.
5. Implement only the current phase.
6. Provide complete updated files.
7. Run relevant tests.
8. Fix discovered errors.
9. Update documentation.
10. Report what was completed and what remains.
11. Ask the user for approval before moving to the next major phase.

Wait for the user's approval before starting another phase.

The user may request changes or corrections before approving the next phase.

## Rule 2: Ask before making important assumptions

If important information is missing, ask the user.

Examples:

- Developer name and contact information.
- GitHub repository URL.
- Preferred license.
- npm publishing details.
- Domain name.
- TLS certificate configuration.
- Environment variables.
- External service credentials, if a future feature actually requires them.

Do not invent personal information, contact details, credentials, or external integrations.

Do not request credentials unnecessarily.

If credentials are required:
- Explain why they are needed.
- Ask the user before integrating the relevant service.
- Create a `.env.example` file.
- Never hardcode secrets.
- Never commit `.env` files.
- Add appropriate environment files to `.gitignore`.

Most core Orbyte functionality should not require external API credentials.

## Rule 3: No existing HTTP server implementations

Do not use these as Orbyte's underlying HTTP engine:

- Express.js
- Fastify
- Koa
- Hono
- Polka
- Node.js `http` module
- Node.js `https` module

Use Node.js built-in low-level modules where appropriate:

- `node:net`
- `node:tls`
- `node:fs`
- `node:fs/promises`
- `node:path`
- `node:crypto`
- `node:stream`
- `node:events`
- `node:os`

The core TCP server must be implemented using `node:net`.

HTTP parsing, HTTP response serialization, routing and request handling must be implemented by Orbyte.

External packages may be evaluated for optional tooling, development and testing, but they must not silently replace the core implementation.

If an external dependency is proposed, explain its purpose and obtain approval when it materially changes the architecture.

## Rule 4: Complete code, not incomplete snippets

When changing a file, provide its complete updated implementation.

Avoid instructions such as:

"Add this line somewhere in your existing code."

Preserve working functionality and existing architecture.

Do not unnecessarily rewrite files that are already working.

## Rule 5: Professional engineering standards

- Use ES Modules.
- Use clear naming conventions.
- Write modular code.
- Separate networking, parsing, routing and response handling.
- Validate untrusted input.
- Handle asynchronous operations properly.
- Use consistent error handling.
- Add automated tests.
- Avoid unnecessary dependencies.
- Document public APIs.
- Avoid giant files containing unrelated functionality.

Never claim a feature is implemented until it actually works and has been tested.

# 3. PROJECT ARCHITECTURE

Orbyte will consist of two main parts.

### A. Orbyte Engine

The actual web server implementation.

### B. Orbyte Developer Experience

A small, polished website introducing Orbyte, explaining its architecture, demonstrating examples and helping newcomers understand how to use it.

The website must be served using Orbyte itself once static file serving is implemented.

# 4. PROPOSED COMPLETE FOLDER STRUCTURE

Build this structure progressively. Do not create dozens of empty files during initial setup.

```text
orbyte/
│
├── src/
│   │
│   ├── core/
│   │   ├── server.js
│   │   ├── connection.js
│   │   ├── socket.js
│   │   ├── lifecycle.js
│   │   └── config.js
│   │
│   ├── transport/
│   │   ├── tcp-server.js
│   │   ├── connection-manager.js
│   │   ├── socket-manager.js
│   │   └── buffer-manager.js
│   │
│   ├── http/
│   │   ├── parser/
│   │   │   ├── request-parser.js
│   │   │   ├── header-parser.js
│   │   │   ├── body-parser.js
│   │   │   └── parser-errors.js
│   │   │
│   │   ├── request.js
│   │   ├── response.js
│   │   ├── status-codes.js
│   │   ├── methods.js
│   │   ├── headers.js
│   │   └── serializer.js
│   │
│   ├── router/
│   │   ├── router.js
│   │   ├── route.js
│   │   ├── route-matcher.js
│   │   └── params.js
│   │
│   ├── middleware/
│   │   ├── middleware-engine.js
│   │   ├── middleware-stack.js
│   │   └── built-in/
│   │       ├── logger.js
│   │       ├── cors.js
│   │       └── json.js
│   │
│   ├── static/
│   │   ├── static-server.js
│   │   ├── mime-types.js
│   │   └── file-stream.js
│   │
│   ├── security/
│   │   ├── path-validator.js
│   │   ├── request-limits.js
│   │   ├── header-security.js
│   │   └── tls-server.js
│   │
│   ├── errors/
│   │   ├── orbyte-error.js
│   │   ├── http-error.js
│   │   └── error-handler.js
│   │
│   ├── utils/
│   │   ├── mime.js
│   │   ├── logger.js
│   │   └── validators.js
│   │
│   └── index.js
│
├── examples/
│   ├── basic-server/
│   ├── routing/
│   ├── middleware/
│   ├── json-api/
│   └── static-files/
│
├── playground/
│   ├── public/
│   │   ├── index.html
│   │   ├── styles.css
│   │   ├── script.js
│   │   └── assets/
│   │
│   └── README.md
│
├── docs/
│   ├── introduction.md
│   ├── architecture.md
│   ├── installation.md
│   ├── getting-started.md
│   ├── configuration.md
│   ├── routing.md
│   ├── middleware.md
│   ├── request-response.md
│   ├── static-files.md
│   ├── security.md
│   ├── troubleshooting.md
│   └── contributing.md
│
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── protocol/
│   ├── security/
│   └── performance/
│
├── scripts/
│   ├── test.js
│   └── benchmark.js
│
├── .github/
│   └── workflows/
│       └── tests.yml
│
├── .gitignore
├── .env.example
├── LICENSE
├── package.json
├── package-lock.json
├── README.md
└── CONTRIBUTING.md
```

Important: This is the target architecture, not the initial setup requirement.

Create folders and files only when their corresponding functionality is being implemented.

# 5. DEVELOPMENT ROADMAP

Follow these phases in order.

## PHASE 1 — Foundation and Project Setup

Objectives:

- Understand TCP, HTTP, sockets and networking fundamentals.
- Initialize the Node.js project.
- Configure ES Modules.
- Establish naming conventions.
- Create the initial folder structure.
- Configure scripts.
- Set up the testing strategy.
- Establish Git conventions.

Deliverables:

- Working project initialization.
- `package.json`.
- `.gitignore`.
- Initial README.
- Basic architecture documentation.

Do not implement the entire server yet.

## PHASE 2 — TCP Networking Engine

Build the actual TCP server using `node:net`.

Implement:

- TCP server creation.
- Listening on a configurable host and port.
- Client connection handling.
- Incoming data events.
- Socket writes.
- Connection closing.
- Error handling.
- Connection logging.
- Graceful shutdown.

Create a simple echo server for initial testing.

Test using a custom TCP client.

Deliverable: A functioning TCP networking foundation.

## PHASE 3 — HTTP/1.1 Request Parser

This is one of the most important parts.

Implement a custom HTTP parser.

Understand and process:

- Request line.
- HTTP methods.
- Request targets.
- HTTP version.
- Request headers.
- Header validation.
- Request body.
- Content-Length.
- Chunked transfer encoding.
- Query parameters.
- Malformed requests.

Critical networking requirements:

TCP is a byte stream, not a message protocol.

The parser must handle:

- Partial request arrival.
- Multiple chunks.
- Multiple requests on persistent connections.
- Buffer boundaries.
- Incomplete messages.
- Invalid messages.
- Request size limits.

Do not assume one TCP `data` event represents one complete HTTP request.

Implement safe message framing and strict validation.

## PHASE 4 — HTTP Response Engine

Build Orbyte's response serializer.

Implement:

- HTTP status line.
- Status codes.
- Response headers.
- Content-Type.
- Content-Length.
- Response bodies.
- JSON responses.
- Plain text responses.
- HTML responses.
- Empty responses.
- Correct connection handling.

Verify that responses are accepted by real browsers and HTTP clients.

## PHASE 5 — Static File Server

Implement:

- HTML delivery.
- CSS delivery.
- JavaScript delivery.
- Image delivery.
- MIME type detection.
- File streaming.
- 404 responses.
- Directory handling.
- File size limits where appropriate.

Security is essential.

Prevent:

- Path traversal.
- Unauthorized filesystem access.
- Invalid file paths.
- Unsafe directory exposure.

## PHASE 6 — Custom Routing Engine

Create a developer-friendly routing API.

The intended experience should eventually resemble:

```javascript
import { createServer } from "orbyte-server";

const app = createServer();

app.get("/", (req, res) => {
  res.send("Welcome to Orbyte!");
});

app.get("/users", (req, res) => {
  res.json({
    users: []
  });
});

app.post("/users", (req, res) => {
  res.status(201).json({
    message: "User created"
  });
});

app.listen(8080, () => {
  console.log("Orbyte is running!");
});
```

This is the desired API design, not permission to use Express internally.

Implement:

- GET
- POST
- PUT
- PATCH
- DELETE
- HEAD
- OPTIONS
- Route parameters.
- Query parameters.
- 404 handling.
- Route matching.
- Route registration.

The public API must be backed by Orbyte's own engine.

## PHASE 7 — Middleware System

Create a middleware execution engine.

Support:

- Global middleware.
- Route-level middleware.
- Middleware ordering.
- Asynchronous middleware.
- Error-handling middleware.
- Request logging.
- JSON body parsing.
- CORS middleware.

Aim for a familiar developer experience.

Example:

```javascript
app.use(logger());

app.get("/users", (req, res) => {
  res.json({
    users: []
  });
});
```

## PHASE 8 — Developer-Friendly Features

Implement:

- Request and response helpers.
- Custom error handling.
- Configuration management.
- Environment variables.
- Request logging.
- Graceful shutdown.
- Custom 404 pages.
- Custom error pages.
- Request timeouts.
- Connection limits.
- Configurable request size limits.

Consider API ergonomics carefully.

## PHASE 9 — Security and HTTPS

Implement and test:

- TLS using Node.js `tls`.
- HTTPS configuration.
- Certificate and private key loading.
- Secure defaults.
- Request validation.
- Header validation.
- Request size restrictions.
- Timeouts.
- Connection limits.
- Path traversal prevention.
- HTTP request-smuggling protections.
- Safe handling of malformed requests.

Never log private keys, passwords or secrets.

Do not claim HTTPS is secure merely because a TLS socket can be opened.

## PHASE 10 — Performance and Reliability

Improve:

- Concurrent connection handling.
- Buffer management.
- File streaming.
- Memory consumption.
- Backpressure.
- Connection reuse.
- Keep-alive.
- Error recovery.
- Resource cleanup.

Add benchmarks comparing Orbyte with established servers.

Do not optimize before measuring.

## PHASE 11 — Documentation and Developer Experience

Create complete documentation.

Provide:

- Installation guide.
- Quick start.
- API reference.
- Configuration guide.
- Routing examples.
- Middleware examples.
- Static file examples.
- Error handling guide.
- HTTPS guide.
- Troubleshooting.
- Contribution instructions.

## PHASE 12 — Testing and Release Preparation

Before considering a stable release:

- Run unit tests.
- Run integration tests.
- Test with real browsers.
- Test with curl.
- Test malformed HTTP requests.
- Test persistent connections.
- Test simultaneous connections.
- Test security boundaries.
- Test large request bodies.
- Test file streaming.
- Verify resource cleanup.

Only publish to npm after checking package name availability, licensing, security and release readiness.

# 6. ORBYTE INTRODUCTORY WEBSITE

Create a small but polished website for Orbyte newcomers.

This is not supposed to become a huge marketing website.

Its purpose is to introduce the project and make its architecture understandable.

The website should eventually be served by Orbyte itself.

## Design direction

Visual identity:

- `#101211` Terminal Black
- `#DADDD5` Silver Ash
- `#B6F500` Electric Lime

STRICTLY PROHIBITED:

- Purple.
- Violet.
- Blue.
- Neon blue.
- Radiant or glowing effects.
- Excessive gradients.
- Excessive glassmorphism.
- Generic AI-generated dashboard aesthetics.
- Overloaded animations.
- Unnecessary decorative elements.

The design must feel professionally crafted by a human designer.

Use spacing, hierarchy, alignment, typography and restrained details to create visual quality.

## Website sections

### 1. Navigation

- Orbyte logo.
- Home.
- Architecture.
- Documentation.
- Examples.
- GitHub link.

### 2. Hero section

Headline:

"The web server, built from the ground up."

Description:

"Orbyte is an independent HTTP server implementation engineered with JavaScript and Node.js. Explore networking, HTTP internals and a developer-friendly server framework."

Buttons:

- Explore Orbyte.
- Read Documentation.

### 3. What is Orbyte?

Explain in simple language:

- What a web server does.
- How browsers communicate with servers.
- Why TCP matters.
- What HTTP does.
- Why Orbyte is being built from scratch.

Make this section understandable to someone who has never built a web server.

### 4. Architecture visualization

Create a clean technical diagram showing:

Browser
↓
TCP Connection
↓
HTTP Parser
↓
Request Handler
↓
Routing Engine
↓
Middleware
↓
Response Engine
↓
Browser

Explain each component in simple terms.

### 5. Features

Show implemented features separately from planned features.

Never present roadmap items as completed functionality.

### 6. Getting started

Provide a clear installation and usage example.

Only show commands and APIs that actually work in the current implementation.

### 7. Code example

Show a real Orbyte example once the routing API exists.

### 8. Roadmap

Display development progress and upcoming milestones.

The website should reflect the actual project state.

### 9. Footer

Include:

- Orbyte branding.
- Short project description.
- GitHub repository.
- Documentation link.
- Developer name.
- Developer contact email.
- Copyright notice.
- MIT License link.

IMPORTANT:

Ask the user for the developer's preferred name, contact email and GitHub URL before publishing personal contact information.

Until then, use clearly marked placeholders or omit the unavailable information.

Never invent contact details.

# 7. API DESIGN GOALS

The eventual Orbyte API should be intuitive and familiar to developers.

Target example:

```javascript
import { createServer } from "orbyte-server";

const app = createServer({
  port: 8080,
  host: "127.0.0.1"
});

app.use(async (req, res, next) => {
  console.log(req.method, req.url);
  await next();
});

app.get("/", (req, res) => {
  res.send("Hello from Orbyte!");
});

app.get("/api/info", (req, res) => {
  res.json({
    name: "Orbyte",
    version: "1.0.0"
  });
});

app.listen();
```

The final API may evolve during development.

Do not force this API if a different design is technically better.

Keep the public API stable, documented and easy to understand.

# 8. TESTING REQUIREMENTS

Testing is not optional.

Use Node.js built-in testing facilities initially where practical.

Every important feature should have automated tests.

Testing should include:

- TCP connection tests.
- HTTP parser tests.
- HTTP serialization tests.
- Route matching tests.
- Middleware execution tests.
- Static file tests.
- Invalid request tests.
- Security tests.
- Integration tests.

Test both successful and unsuccessful cases.

Do not mark a phase complete simply because the code runs without crashing.

# 9. PACKAGE AND RELEASE REQUIREMENTS

The proposed package name is:

`orbyte-server`

Before publishing:

- Check npm package availability.
- Verify package naming.
- Define supported Node.js versions.
- Configure package exports.
- Exclude tests and unnecessary development files from the published package.
- Include README and LICENSE.
- Add versioning conventions.
- Test installation in a separate example project.

Do not publish anything without the user's explicit approval.

# 10. SECURITY AND QUALITY EXPECTATIONS

Treat network requests as untrusted input.

Implement reasonable limits for:

- Request headers.
- Request bodies.
- Connection counts.
- Header parsing.
- Timeouts.
- File access.

Handle HTTP framing correctly.

Reject ambiguous or malformed requests safely.

Do not assume that HTTP/1.1 is trivial to implement.

Use RFC 9110 and RFC 9112 as primary references for HTTP semantics and HTTP/1.1 message syntax and routing.

Avoid claiming full HTTP compliance until it has been systematically tested.

# 11. CODEX WORKING INSTRUCTIONS

Codex must act as a senior software engineer and technical mentor.

The user is learning how web servers work, so explain important architectural decisions rather than silently generating large amounts of code.

For each development task:

1. Inspect existing files before editing.
2. Identify the current project phase.
3. Understand the existing implementation.
4. State the exact files that need to change.
5. Implement the requested work.
6. Include complete updated code in the workspace.
7. Run relevant tests.
8. Explain test results.
9. Update README and documentation when necessary.
10. Report remaining work.

Do not:

- Skip roadmap phases.
- Generate the entire project in one attempt.
- Replace Orbyte's engine with Express or another framework.
- Create unnecessary dependencies.
- Delete working code without a reason.
- Invent test results.
- Pretend unfinished functionality works.
- Ignore security implications.
- Publish packages without approval.
- Ask for secrets that are not required.

When a missing credential or configuration is genuinely necessary, stop and ask the user rather than inventing a value.

If the requested task is too large, break it into smaller milestones and ask the user which milestone to implement first.

# 12. DEFINITION OF SUCCESS

Orbyte should eventually become:

1. A functioning independently implemented HTTP/1.1 server.
2. A reusable JavaScript server framework.
3. A developer-friendly alternative in the spirit of Express.js.
4. A well-documented open-source project.
5. A secure and thoroughly tested software project.
6. An educational demonstration of how web servers actually work.

The most important achievement is that Orbyte's core networking and HTTP implementation genuinely belongs to Orbyte.

We are not simply creating another wrapper around an existing web server.

---

# FINAL INSTRUCTION TO CODEX

Start by inspecting the existing Orbyte repository and its current files.

Do not immediately generate the entire roadmap.

First, determine the actual implementation status of the project, compare it with this specification, and identify what already exists.

Preserve working code.

Then present a concise Phase 1 completion and gap analysis.

If the current project is already beyond Phase 1, do not unnecessarily restart it. Recommend the next unfinished phase.

Ask the user before making significant architectural changes or requesting missing personal information.

Implement one approved milestone at a time.

**Build Orbyte properly. One layer at a time.**
