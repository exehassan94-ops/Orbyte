# Phase 13 HTTP conformance report

Orbyte checks selected origin-server behavior against
[RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110.html) and
[RFC 9112, HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html).
Passing these examples does not establish complete HTTP compliance.

## Reproduce

Run `npm run test:conformance` in a checkout with Node.js 22 or newer.
Run `npm test` after installing [development prerequisites](installation.md)
to include the existing integration, security and reliability tests.
Each row corresponds to a numbered file in [tests/conformance](../tests/conformance/).
For example, run `node --test tests/conformance/06-head.test.js` to isolate HEAD.

## Generated request checks

Every normal run includes 128 deterministic upload examples. The extended
reliability workflow runs daily at 02:23 UTC or on manual dispatch. It checks
50,000 valid uploads with a fresh starting seed, varying methods, binary data,
HTTP chunk sizes and TCP splits independently. These in-memory property tests
check decoded values and message boundaries. They do not measure parser
coverage or establish security assurance.

Replay one case with the seed printed on failure, for example in PowerShell:

```powershell
$env:ORBYTE_CASE_SEED = "42"
$env:ORBYTE_CASE_COUNT = "1"
node --test tests/conformance/fragmentation.test.js
Remove-Item Env:ORBYTE_CASE_SEED, Env:ORBYTE_CASE_COUNT
```

See also [proxy interoperability](proxy-tests.md), [browser tests](../playground/README.md)
and [soak testing](release.md).

## Phase 13 local results

The counts below describe the original Phase 13 run. The
[conformance suite](../tests/conformance/) now includes additional tests
for fragmented requests and concurrent connections.

All 24 tests below passed on Windows with Node.js 26.15.0. The complete
suite passed after each numbered step, ending at 201 tests. One initial
run at step 2 timed out connecting to localhost in an existing upload test.
The rerun used two concurrent test files. No test was disabled.

| Area | RFC and sections | Behavior checked |
| --- | --- | --- |
| 01 Request line | 9112 §§2.2, 3 | Leading CRLF, single spaces, unusual whitespace, absolute targets, authority, exact byte limit |
| 02 Fields | 9112 §§3.2, 5 and 9110 §5.3 | Required Host, repeated field order, optional whitespace, folding, size and count limits |
| 03 Framing | 9112 §§6.1–6.3 | Decimal octets, length limits, conflicting framing fields in either order, final coding and closure |
| 04 Chunked content | 9112 §7.1 | Hex sizes, extensions, trailer separation and limits, incomplete data and rejected trailers |
| 05 Persistence | 9112 §§9.3, 9.6 | Connection reuse, request cap and close precedence |
| 06 HEAD | 9110 §§8.6, 9.3.2 | UTF-8 byte counts, GET metadata, explicit HEAD and custom errors without body bytes |
| 07 Pipelining | 9112 §9.3.2 | Ordered async replies across 26 requests, a bodyless HEAD and a later parse failure |
| 08 Methods | 9110 §§9, 10.2.1, 15.5.6 | OPTIONS for server and resource, custom OPTIONS, Allow, method case and unsupported CONNECT |
| 09 Expectations | 9110 §10.1.1 | One interim 100 before a delayed upload, empty and oversized bodies, legacy requests and 417 |
| 10 End of stream | 9112 §§8, 9.6 | Clean EOF, incomplete line, headers, fixed and chunked bodies, final response after client half-close |
| 11 Versions | 9110 §6.2 and 9112 §2.3 | HTTP/1.0 through 1.9, Host rules, invalid syntax and unsupported major versions |
| 12 Responses | 9110 §§6.6.1, 8.6, 15 | Date, bodyless statuses, selected mandatory headers, upgrade rejection and extension status codes |

The parser tests split selected valid messages at every byte boundary.
Selected invalid inputs run both as a single buffer and one byte at a time.
TCP tests use local ephemeral ports and check raw responses, including
their end boundaries. They do not depend on external websites.

## Operating limits in v0.3.1

Orbyte handles HTTP/1.1 and a subset of HTTP/1.0. A connection starts idle,
reads headers and any body, runs the handler and writes replies in order.
A slow first reply delays queued requests. By default up to 100 connections
can run concurrently with no per-connection request count cap.

Requests buffer up to 1 MiB each by default. With [streaming](api.md#streaming-uploads),
handlers can start after headers and consume bytes while the upload continues.
Check cancellation before committing application changes. A disconnect cannot
undo a database write. Set application-specific limits as well as parser limits.

The default idle timer is 15 seconds. Request reading, handler execution and
response writes have separate 30-second timers. Shutdown allows 5 seconds.
Timers cannot interrupt synchronous JavaScript. See [configuration](configuration.md).

For public deployments use [TLS](https.md) with a valid certificate (direct
TLS requires TLS 1.3) or terminate HTTPS at a trusted reverse proxy. Restrict
direct access to the backend and align proxy body limits and timeouts.
The server does not supply application authorization or distributed rate limits.

## Scope and limitations

- Strict single spaces, CRLF, duplicate framing rejection and finite limits
  are Orbyte policies. Some RFC alternatives allow more tolerant parsing.
- Only chunked request transfer coding is decoded. Orbyte does not implement
  tunneling, protocol upgrades, or a general proxy. HTTP/1.2 through 1.9
  test forward compatibility of the version syntax, not new protocol features.
- Response checks cover field presence and selected constraints. Applications
  remain responsible for challenge syntax, multipart formatting, validators
  and representation-specific values. See the [API guide](api.md#response).
- The tests do not cover every field grammar, caching rule, intermediary,
  operating system or network timing. Future work should expand conditional
  requests, negotiation and interoperability with independent HTTP clients.
