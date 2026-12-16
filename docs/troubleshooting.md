# Troubleshooting

First try `node examples/basic-server/server.js 8081` and open
[the local endpoint](http://127.0.0.1:8081/). Stop the example after checking it.

| Symptom | What to check |
| --- | --- |
| Cannot resolve `orbyte-server` | Place your ES module in this checkout alongside `package.json`. Check [installation](installation.md). |
| `EADDRINUSE` | Stop a previous example or select another port. Check whether `listen(port)` overrides `ORBYTE_PORT`. |
| Environment settings ignored | Load the file with Node's `--env-file` option and enable `env: true`. Explicit options win. |
| 400 | Check HTTP/1.1, Host, CRLF, framing, path encoding and JSON syntax. Parser failures precede middleware. |
| 404 or 405 | Check case, trailing slash and method. Inspect Allow and [route precedence](routing.md). For files check the public root and size cap. |
| 408 or silent disconnect | Check the request deadline, idle timeout, write timeout, keep-alive cap and connection count. |
| 413, 414 or 431 | Check body and JSON limits, request-line length or header bytes and field count respectively. See [configuration](configuration.md). |
| 415 or 417 | Send UTF-8 JSON without compression for JSON routes. Omit Expect because interim responses are unsupported. |
| Empty 500 | Ensure precisely one response is prepared. Check duplicate headers and [error handling](error-handling.md). |
| TLS connection fails | Check file permissions, dates, chain, hostname, TLS 1.3 support and HTTPS port. See [HTTPS](https.md). |
| Tests cannot find OpenSSL | Check the executable on PATH or the Git for Windows installation. Restart the terminal after changing PATH. |

For a reproducible report, include Node version, OS, minimal route and
sanitized request and response details. Remove credentials, cookies,
private paths and personal information.
