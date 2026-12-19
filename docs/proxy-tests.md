# HTTP reverse proxy checks

Run `node scripts/check-proxies.js` from the repository root on Ubuntu 24.04
with Node.js 22+ and the Ubuntu `nginx` and `haproxy` binaries on PATH.
Run as an ordinary user on a disposable runner. The script launches its own
foreground processes using temporary configuration files and loopback ports.
It leaves the system service configurations alone.

The same six requests run directly against Orbyte and then through each proxy.
An injected test header confirms which proxy reached Orbyte. The checks cover
HTTP/1.1 routing with repeated query parameters, HEAD metadata, fixed-length
and chunked client uploads, streamed response integrity and a missing route.
They check application-level results because intermediaries can reframe bodies.
They do not test TLS, HTTP/2, production proxy settings or forwarding trust.

For a baseline without proxies, run `node scripts/check-proxies.js --direct`.
The default command fails if either proxy is unavailable.
