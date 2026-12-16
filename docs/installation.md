# Installation

Use Node.js 22 or newer with npm. In your project directory, run

```sh
npm install orbyte-server@0.1.0
```

Then [create a JSON endpoint](getting-started.md) in an ES module.

## Run from a repository checkout

Open a terminal in the directory containing `package.json` and `src/`. The engine
has no external dependencies. You can run it directly without installing packages.

```sh
node --version
npm --version
node examples/basic-server/server.js
```

Open [the local server](http://127.0.0.1:8080/) and look for **Welcome to Orbyte!**
Press Ctrl+C to stop it. If the port is busy, append `8081` to the command
and open port 8081 instead.

## Verify your checkout

Run `npm --prefix playground ci` once for the React website integration test.
Then run `npm test`. The suite uses loopback sockets and temporary files. HTTPS
tests require OpenSSL with `req -addext` support on PATH or the copy bundled
with Git for Windows. The curl checks skip when curl is unavailable.
In PowerShell, use `npm.cmd test` if script execution is restricted.

The name `orbyte-server` resolves through this repository's package exports.
Keep tutorial files inside the checkout when using this approach.

Next, [create a JSON endpoint](getting-started.md).
