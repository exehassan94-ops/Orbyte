# Error handling

Use explicit responses for expected failures. Reserve error middleware for
unexpected exceptions and rejected work. Add the following before the
[quick start](getting-started.md) listener.

```js
app.notFound((req, res) => res.json({ error: "Route missing" }));
app.errorPage(405, (req, res) => res.text("Method unavailable"));

app.get("/failure", async () => {
  throw new Error("Example failure");
});
app.onError((error, req, res, next) => {
  res.status(500).json({ error: "Request failed" });
});
```

Visit `/missing` for a JSON 404, send POST to `/` for 405 with Allow, or
visit `/failure` for a JSON 500. Keep stack traces and secrets out of replies.

## Which handler runs?

Default console diagnostics use HANDLER_FAILED or HANDLER_TIMEOUT without
the exception text. With `NODE_ENV=development`, the console also receives
the exception and its stack, including failures reaching a custom 500 page.
Keep development logs private. Alternatively, supply a private logger. Its `error` method
receives the message, original exception and code for handler failures.
Redact sensitive values before logging. The client receives an empty final
error response. An application exception cannot select a parser status
through its `code`. TLS file and credential errors use TLS_READ_FAILED
and TLS_INVALID. Listener diagnostics distinguish SOCKET_ERROR,
LISTENER_ERROR and SHUTDOWN_FAILED. Native startup errors retain their codes.

- An explicit `res.status(404).empty()` finishes the request directly.
  Automatic routing failures use `app.errorPage(status, render)` when
  registered. `app.notFound` is shorthand for 404. Renderers inherit the
  status and any Allow field. Register each status only once.
- Throw, reject or call `next(error)` before preparing a response. An
  upstream middleware can catch the failure and reply. Otherwise error
  handlers run in order with a default status of 500. Use `next()` to pass
  the same error or `next(otherError)` to replace it.
- A registered 500 page is the final renderer for forwarded errors. If
  nothing handles the failure, or a handler fails after preparing its reply,
  the HTTP layer falls back to an empty 500 and closes the connection.
  A failure during streaming closes the socket without a second response.
- Header errors and buffered parser errors bypass handlers. In streaming
  mode, malformed framing rejects the read and Orbyte closes the connection
  with a protocol error when possible. See [troubleshooting](troubleshooting.md)
  for request limits, unsupported expectations and timeouts.

Catch startup failures around `await app.listen()`. A bind error or invalid
TLS configuration occurs before requests can reach middleware.

When a handler throws before preparing a reply, error handling starts with
status 500. Custom error handlers and 500 pages retain `Vary` and
`Access-Control-*` fields. Explicit error headers override inherited CORS
values. Other fields must be set again.
