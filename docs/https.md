# HTTPS

Orbyte accepts TLS 1.3 and serves HTTP/1.1 over the encrypted connection.
Use a certificate suitable for the hostname your clients will request.
For a local test without supplying credentials, run
`node --test tests/security/https.test.js`. The test generates temporary
localhost credentials and checks both trusted and rejected connections.

## Configure a listener

Save this as `secure.mjs` beside `package.json`. It reads paths from the
environment explicitly. The `env` option for server configuration is independent.

```js
import { createServer } from "orbyte-server";

const app = createServer({
  tls: {
    certFile: process.env.ORBYTE_CERT_FILE,
    keyFile: process.env.ORBYTE_KEY_FILE,
    handshakeTimeoutMs: 10000,
  },
});
app.get("/", (_, res) => res.text("Ready"));
await app.listen(8443);
process.once("SIGINT", () => app.close());
```

Set `ORBYTE_CERT_FILE` to a PEM chain with the leaf certificate first.
Set `ORBYTE_KEY_FILE` to the matching unencrypted PEM key file. Store the
key outside the checkout and static root with restricted permissions.
Set only paths in the environment. Never print key contents.

Run `node secure.mjs`. For a localhost certificate issued by a trusted CA,
check `https://localhost:8443/` and expect `Ready`. For a private CA,
use `curl --cacert path/to/ca.pem https://localhost:8443/` with the
appropriate CA file. On Windows use `curl.exe`. Keep verification enabled.

## TLS profile

The listener requires at least TLS 1.3 and uses the Node/OpenSSL default
cipher policy. Clients offering ALPN must include HTTP/1.1. The server
does not offer HTTP/2. It loads one certificate chain for the listener.
SNI does not select different certificates. Use a chain covering every
served hostname. There is no built-in client certificate authentication
or live certificate rotation. Replace the certificate and key together
and restart the listener. Pending handshakes use the same connection
pool as established requests.

## Operational checks

- Missing or unreadable files, invalid leaf dates and key mismatches reject
  startup. Omit `tls` only when deliberately serving plain HTTP.
- The handshake timeout defaults to 10000 ms and must be a positive integer
  up to 2147483647. Pending handshakes count toward `maxConnections`.
- Clients verify the chain and hostname. Check expiry and restart the listener
  after replacing certificates. Application authorization and proxy settings
  remain separate responsibilities. See [transport details](architecture.md#https).
