Orbyte HTTP Server — Remediation Plan

Purpose

This document tracks the security, correctness, performance, and reliability improvements required for Orbyte.

Codex must review the existing implementation before making changes. Every issue must be investigated, fixed individually, and verified with regression tests.

Do not assume an issue exists until the source code has been inspected.

## Baseline before P0.1

- Local Windows x64, Node 26.15.0, npm 11.21.3. Orbyte 0.2.1 at ce52d3f plus working changes. Node >=22, CI matrix 22/24/26 on Linux and Windows. No root tsconfig. The package checker invokes strict tsc directly.
- Existing edits in CHANGELOG, README, package.json, docs/{api,architecture,roadmap}, src/core/config.js, src/http/{http-server,serializer,parser/{header-parser,request-line,request-parser}}, all four middleware files and tests/{integration/features,protocol/{header-parser,request-line}}. Untracked before starting: this checklist, docs/conformance.md and tests/conformance/. Preserved. Existing git diff --check warning at src/core/config.js:15 (trailing whitespace).
- Lockfile installs at root, playground and tests/types succeeded. npm test passed 201, failed 0, skipped 0. No coverage percentage configured. Website build and npm run test:types (including offline install, consumer and strict compilation) passed.
- npm run benchmark, 16 persistent loopback clients, 10,000 measured GETs per engine after warmup. Orbyte 13,264 requests/s, p95 2.976 ms. Node HTTP reference 26,238 requests/s, p95 1.948 ms. Single samples are variable and do not measure uploads or demonstrate production capacity.

## Initial findings

- **CONFIRMED** src/http/parser/request-parser.js RequestParser.end leaves needsContinue true when EOF follows an Expect header without the declared body. The listener checks after push only. No extra wire reply observed.
- **NOT APPLICABLE** Missing length guards. HeaderParser.addField rejects repeated or competing framing, BodyParser.requestLength checks decimal syntax, safe range and configured size. BodyParser.push returns unused bytes. RequestParser.#fail prevents reuse and listenHttp closes on parse errors.
- **CONFIRMED** RequestParser.push waits for the complete BodyParser or ChunkDecoder result before src/http/request-listener.js readRequests yields. src/core/server.js dispatch resolves routes then runs middleware. src/middleware/built-in/json.js json applies a separate limit after buffering. Memory scales with concurrent bodies. Track under P1.1.
- **CONFIRMED** src/http/connection-lifecycle.js createLifecycle shares one absolute read deadline and tracks idle peers. src/http/http-server.js respond and write separately handle handler cancellation and individual writes. No separate aggregate response budget. A slow response holds later requests on that socket.
- **NOT APPLICABLE** Missing connection tracking or TLS timeout. src/transport/tcp-server.js listenTcp counts sockets before TLS, removes on close and bounds shutdown. src/security/tls-server.js createTlsServer requires TLS 1.3 and configures handshake expiry.
- **SUSPECTED** Cleanup races between timeouts, writes and closure need explicit lifecycle checks. No leak established. Static serving validates opened file identity before src/static/file-stream.js streamFile reads. A writable tree changing during reads remains outside the trusted immutable deployment model.

## Validation log

Each row uses targeted tests plus tests/performance/reliability.test.js, npm test (including security and integration), npm --prefix playground run build, npm run test:types and npm run benchmark. Rates refer to Orbyte and p95 is in milliseconds.

- **P0.1 VERIFIED** Cleared pending Continue on end in src/http/parser/request-parser.js. tests/protocol/request-parser.test.js covers EOF for both body modes, invalid, conflicting and oversized lengths, and closed parser reuse. Existing guards retained. Focused 18, full 203 passed. Build, package, types passed. 12,413 req/s, p95 3.090. Reviewed against starting tree. No public API change.

- **P0.2 VERIFIED** No runtime gap observed in HeaderParser.addField, RequestParser.#fail or listenHttp. Added tests/security/request-smuggling.test.js for ambiguous fields, whitespace, malformed chunks, residual data and independent peers. Focused 8, full 205 passed. Build, package, types passed. 12,980 req/s, p95 2.998. Test-only diff reviewed. No proxy equivalence claim.

- **P0.3 VERIFIED** No partition-dependent result observed in RequestParser.push/end. Added tests/protocol/fragmentation.test.js with 128 reproducible mixed binary pipelines and all truncated prefixes of a chunked fixture. Focused 11, full 207 passed. Build, package, types passed. 12,447 req/s, p95 3.076. Test-only diff reviewed. Finite samples do not prove all partitions.

- **P0.4 VERIFIED** ChunkDecoder.push, #charge and #addTrailer already bound decoded data, lines, metadata and count. Extended tests/protocol/chunk-decoder.test.js for a fragmented 1 MiB chunk and exact 64 KiB / 100-field trailer boundaries. Focused 27, full 209 passed. Build, package, types passed. 10,497 req/s, p95 3.846. Test-only diff reviewed. Benchmark variation without engine changes limits comparisons.

- **P0.5 VERIFIED** CONFIRMED read timer remained armed while listenHttp flushed a parse error. src/http/connection-lifecycle.js now tracks explicit states, src/http/parser/request-parser.js and src/http/request-listener.js identify partial bodies. src/http/http-server.js retires read timers before final writes and settles write cleanup once on callback, close, throw or deadline. tests/integration/connection-lifecycle.test.js covers deadline retirement, terminal cleanup and 12 client resets. Focused 43, full 211 passed. Build, package, types passed. 11,956 req/s, p95 3.205. Internal changes reviewed. Application cancellation remains cooperative.

- **P0.6 VERIFIED** Serial readRequests and listenHttp already isolate pipelines. Extended tests/conformance/07-pipeline.test.js with a gated handler, independent peer and handler-directed close. Focused 27, full 212 passed. Build, package, types passed. 2,767 req/s, p95 13.123, repeat 4,856 / 5.611. Both engines slowed with no runtime changes since P0.5. Performance attribution needs controlled measurements. Reviewed test and docs/architecture.md state table. No API changes.

- **P0.7 VERIFIED** CONFIRMED src/http/http-server.js write queued an entire buffered reply. It now submits at most 64 KiB at once under one deadline. tests/performance/reliability.test.js covers byte accuracy, a stalled reader and connection release. Focused 36, full 214 passed. Build, package, types passed. 2,096 req/s, p95 23.424. Alternating isolated comparisons using reconstructed pre-P0 code and current code gave before 3,120 and 1,564 versus after 4,891 and 8,378 req/s. Too variable for performance claims. Reviewed. No new configuration. See docs/configuration.md for shared caps and memory limitations.

- **P0.8 VERIFIED** src/security/path-validator.js createPathResolver and createAssetCheck enforce path and inventory identity. src/static/static-server.js sendAsset validates the opened handle. tests/integration/static-server.test.js checks Unicode spellings and pathname replacement. Focused 36, full 216 passed. Build, package, types passed. 12,162 req/s, p95 3.172. Linux and Windows CI passed at 88f2238. Keep assets read-only during streams.

### P0 reproduction

From the root, use npm ci with --ignore-scripts in the root, playground and tests/types. Run node --test --test-concurrency=2 with the files below plus tests/performance/reliability.test.js. Then run the four validation commands above. Paths below are relative to tests/ and use the .test.js suffix.

| Step | Additional focused suites                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| P0.1 | protocol/request-parser, conformance/03-framing, protocol/body-parser                                                                       |
| P0.2 | security/request-smuggling, security/request-validation, conformance/03-framing                                                             |
| P0.3 | protocol/fragmentation, protocol/request-parser                                                                                             |
| P0.4 | protocol/chunk-decoder, conformance/04-chunks, conformance/10-eof, integration/http-server                                                  |
| P0.5 | integration/connection-lifecycle, integration/features, security/hardening, security/https, integration/tcp-server, integration/file-stream |
| P0.6 | conformance/07-pipeline, integration/routing, integration/request-listener, integration/http-server                                         |
| P0.7 | unit/config, integration/features, integration/large-body, security/https, integration/file-stream                                          |
| P0.8 | security/path-validator, security/hardening, integration/static-server, integration/file-stream                                             |

Final P0 Windows result was 216 passed, 0 failed, 0 skipped. No dependency or public API additions in P0. See docs/conformance.md for historical Phase 13 counts. All six GitHub Actions matrix jobs passed at 88f2238. P1 results below are local unless indicated.

Progress Rules

- [ ] Work on one issue at a time.
- [ ] Investigate the root cause before changing code.
- [ ] Add regression tests for every confirmed issue.
- [ ] Run aggressive tests after every implementation.
- [ ] Run the existing test suite after every change.
- [ ] Preserve existing APIs and functionality unless a change is necessary.
- [ ] Never remove or weaken tests to make them pass.
- [ ] Record implementation details and test results.
- [ ] Do not move to the next issue until the current issue is verified.

---

P0 — Critical: HTTP Correctness and Security

- [x] P0.1 — Correct HTTP request framing and Content-Length handling.
- [x] P0.2 — Prevent HTTP request smuggling vulnerabilities.
- [x] P0.3 — Handle arbitrary TCP packet fragmentation correctly.
- [x] P0.4 — Correctly implement chunked transfer encoding and trailers.
- [x] P0.5 — Ensure reliable connection lifecycle management and cleanup.
- [x] P0.6 — Ensure HTTP pipelining preserves response order.
- [x] P0.7 — Enforce request, header, body, and connection resource limits.
- [x] P0.8 — Static file checks passed on [Ubuntu and Windows, Node 22/24/26](https://github.com/exehassan94-ops/Orbyte/actions/runs/50309951619) at 88f2238. Trusted read-only roots still required.

P1 — High: Reliability and Networking

All six [GitHub Actions jobs](https://github.com/exehassan94-ops/Orbyte/actions/runs/50313476156) passed on Windows and Ubuntu for Node 22, 24 and 26 at 41d8e50. P2 results below are local.

- [x] P1.1 — Implement bounded-memory request-body streaming.
  - Opt-in streamBodies exposes a single-use readable body via src/http/upload.js. Request listener and parsers emit bounded blocks under existing limits. Middleware json retains its own limit. Fixed socket error cancellation racing close. Config, types and consumer updated. tests/integration/streaming.test.js covers concurrency, framing, cancellation, deadlines and early rejection. 40 focused, 224 full, build, offline package and strict types passed. 2,728 req/s, p95 11.488 ms. Default buffered behavior retained.
- [x] P1.2 — Handle socket backpressure correctly.
  - src/http/http-server.js write waits for the callback and drain when necessary. Cleanup detaches both listeners. Added a real buffered reset in tests/performance/reliability.test.js. 38 focused, 225 full, build, package and types passed. 2,678 req/s, p95 12.725 ms. Existing deadlines and static read sizes retained.
- [x] P1.3 — Implement appropriate request, header, body, and idle timeouts.
  - src/http/upload.js now rejects expired reads instead of returning apparent EOF. tests/integration/streaming.test.js verifies interrupted uploads and independent peers. Shared absolute read, handler, idle, write, handshake and shutdown deadlines retained. 42 focused and 226 full passed with build, package and strict types. 1,101 req/s, p95 34.543 ms.
- [x] P1.4 — Handle client disconnects and request cancellation safely.
  - Extended src/http/http-server.js cancellation to failed response writes and file delivery. tests/performance/reliability.test.js verifies abort on reset. tests/integration/streaming.test.js checks completed signals remain independent. 29 focused and 227 full passed, including build, package and types. 12,375 req/s, p95 2.804 ms. User work still requires cooperative cancellation.
- [x] P1.5 — Implement graceful server shutdown.
  - src/http/http-server.js tracks HTTP tasks until cleanup, including after forced socket closure. tests/integration/connection-lifecycle.test.js verifies repeated shutdown, handler abort and release of a real prepared file. 46 focused and 228 full passed with build, package and types. 9,214 req/s, p95 4.088 ms. File cleanup may finish after the network grace deadline.
- [x] P1.6 — Review and harden TLS configuration.
  - src/security/tls-server.js reads the certificate before loading private key bytes so a failed certificate read cannot orphan a concurrent key read. tests/security/https.test.js adds missing-certificate, ALPN negotiation and concurrent failure cleanup. 25 focused and 230 full passed with build, package and types. 9,270 req/s, p95 4.835 ms. Single certificate and TLS 1.3 policy unchanged.
- [x] P1.7 — Prevent blocking operations from degrading the event loop.
  - scripts/benchmark.js samples server-side delay during measured batches. No synchronous filesystem calls found in src. Request parsing, route matching and JSON operations still run on the main thread. 26 focused plus 230 full passed with build, package and types. 10,350 req/s, p95 4.251 ms, event-loop p99 16.245 ms at 10 ms resolution. Node reference 29,692 req/s, p95 1.072 ms, event-loop p99 11.551 ms. One Windows sample does not justify workers or demonstrate production capacity.

P2 — Medium: API and Operational Reliability

- [x] P2.1 — Prevent invalid or duplicate response commits.
  - src/http/http-server.js now locks preparation during serialization and seals failed or completed replies. tests/integration/response-state.test.js covers reentrancy, recovery and late writes. 45 focused, 233 full, build, package and types passed. 11,461 req/s, p95 3.335 ms.
- [x] P2.2 — Standardize error handling and HTTP error responses.
  - src/http/failure.js centralizes safe final errors for buffered and streamed failures in http-server.js. Stable transport and TLS diagnostics in tcp-server.js and tls-server.js. tests/security/error-boundary.test.js and https.test.js cover private failures, arbitrary app codes and TLS startup. 53 focused, 235 full, build, package and types passed. 12,422 req/s, p95 3.178 ms. Custom logger retains private errors.
- [x] P2.3 — Validate server configuration and reject invalid options.
  - src/core/config.js validates server and limit keys, host, logger and numeric sources. http-server.js separates internal dispatch. tls-server.js rejects unsupported options before binding. tests/unit/config.test.js covers typos and timer boundaries. 43 focused, 237 full, build, package and types passed. 13,646 req/s, p95 2.801 ms. Pass only documented options.
- [x] P2.4 — Improve logging and operational observability.
  - Optional onEvent in config.js and index.d.ts uses src/core/events.js, tcp-server.js, connection-lifecycle.js and http-server.js. tests/integration/events.test.js checks counts, latency, isolation, timeout and parse events without payloads. 35 focused, 239 full, build, package and types passed. 12,297 req/s, p95 3.188 ms. No persistent metrics store.
- [x] P2.5 — Review and improve TypeScript declarations.
  - Infer route params from the path even with middleware, type streaming bytes and test invalid API calls. 39 focused and 239 full tests passed, including a separate strict packed consumer check after correcting widened params.
- [x] P2.6 — Improve internal architecture and separation of responsibilities.
  - Separated response preparation and socket writes from HTTP coordination. Public exports unchanged. 37 focused and 240 full tests passed, plus website build, offline package, strict types and 10,000-request benchmark.

P3 — Quality: Testing, Documentation, and Releases

- [x] P3.1 — Expand unit, integration, protocol, and security tests.
  - 128 seeded binary fragmentation and limit cases plus 32 concurrent framing rejections. Four static scan failures on first run did not recur. 20 focused and 242 full passed on rerun.
- [x] P3.2 — Ensure README, package.json, and published versions are consistent.
  - Local metadata and live npm latest and origin tag matched v0.2.1. 14 focused and 242 full tests passed.
- [x] P3.3 — Document supported HTTP behavior and known limitations.
  - Documented verified defaults, deployment and protocol constraints. 52 focused and 242 full passed.
- [x] P3.4 — Improve CI/CD checks and automated validation.
  - Build and metadata checks added to CI, plus high-severity audit gate. Three local audits clean, 14 focused and 242 full passed. Hosted validation pending push.
- [x] P3.5 — Establish repeatable reliability and performance verification.
  - Added repeatable soak and 24 parallel TLS handshakes. 20 focused and 243 full passed. Both soak runs drained all connections. See docs/release.md for measured memory and timing. Build, package, strict types and benchmark passed after each P3 item.

---

Issue Tracking

For every completed or investigated issue, record:

Field| Details
Issue ID| Example: P0.1
Status| Not investigated / Confirmed / Fixed / Verified / Not applicable
Root cause| What caused the problem
Files changed| Files modified
Tests added| Regression tests created
Tests executed| Commands and results
Compatibility| Whether existing functionality was preserved
Remaining risks| Anything not fully resolved

Completion Criteria

An issue can only be marked Verified when:

1. The root cause has been identified.
2. The implementation has been completed.
3. Regression tests have been added.
4. Relevant aggressive tests pass.
5. The full existing test suite passes, or any pre-existing failures are documented.
6. Type checking and build checks pass where applicable.
7. Existing functionality has been checked for regressions.
8. The final code diff has been reviewed.

Final Goal

Make Orbyte a secure, standards-conscious, reliable, maintainable HTTP/1.1 server with predictable resource usage and thoroughly tested behavior.

Do not claim full HTTP/1.1 compliance or production readiness without sufficient implementation evidence and protocol testing.

## Follow-up audit 01 — Render self-redirect

High severity when the Node service shares the destination hostname.
Approved, reproduced locally, fixed and verified on Windows with Node 26.15.0.
The legacy service issued a 301 even when the destination was the current page.
`playground/server.js` now passes the validated Host to `playground/assets.js`,
which skips migration for the canonical hostname. Only the package homepage
supplies the redirect origin. See `playground/README.md` for deployment behavior.
The service relies on the proxy preserving Host. No deployment was changed.

The new test in `tests/integration/playground.test.js` failed before the fix.
The first sandboxed suite had eight filesystem and TLS failures. All 36
targeted checks passed outside the sandbox, followed by these local checks
with no failures or skips.

| Check | Result | Duration |
| --- | --- | --- |
| npm test | 245 passed | 9.72 s |
| npm run test:conformance | 27 passed | 2.08 s |
| Loopback Render simulation, 10 concurrent connections | 1,000 passed across both hosts, aliases, queries, HSTS, assets, verification and 404s | 1.64 s |
| npm run test:package / test:types | Both passed | 6.21 / 10.55 s |
| npm run check:release / npm --prefix playground run build | Both passed | 1.29 / 3.84 s |
| npm run benchmark | 10,000 Orbyte requests, 14,453/s, p95 2.613 ms | 3.18 s |
| npm run test:soak | 1,721 rounds, RSS 69.8 to 125.8 MB | 60 s workload |

All three npm audits reported zero known vulnerabilities. The benchmark
exercises the engine independently of the website. No performance gain is
attributed to this change. Linux and other Node versions await CI.

## Follow-up audit 02–16

The owner authorized a combined review and local regression run. No release
or deployment was authorized. Results apply to the working tree based on
b101c457, Windows x64, Node 26.15.0.

| Issues | Evidence and disposition |
| --- | --- |
| 02, 13, 14, 16 | See [website audit](docs/audit-website.md). Six pages reachable. Published homepage metadata still needs a future release. |
| 03, 05, 08, 12 | Four cases in tests/integration/audit-middleware.test.js cover failed error pages, pending telemetry, late replies and CORS variation. No defect reproduced. Cancellation remains cooperative and synchronous observers can block. |
| 04, 06, 11 | Three cases in tests/integration/audit-streams.test.js cover mixed binary pipelines, shutdown during upload and renamed assets. No loss or stale access observed. |
| 07 | Eight concurrent 1 MiB replies with delayed readers raised array buffers from 0.28 to 16.53 MB, back to 0.28 MB after collection. Buffering remains a limitation. No change to the API. |
| 09, 10 | Added weak cache validator checks in tests/integration/static-server.test.js and 128 deterministic fragmentation cases in tests/conformance/fragmentation.test.js. Selected behaviors passed. Full compliance, proxy interoperability and exhaustive security coverage remain unproven. |
| 15 | Extended scripts/benchmark.js and docs/release.md with request percentiles, CPU and peak memory. No engine change. |

Final runs had zero failures and zero skips. Targeted tests passed 47/47
in 5.99 s, npm test 254/254 in 11.39 s and test:conformance 28/28 in 2.52 s.
Package, strict types, release checks and playground build passed in 8.52,
7.90, 1.59 and 5.08 s respectively. The 60 s soak completed 1,537 rounds.
RSS grew from 70.1 to 124.6 MB while heap usage fell from 8.33 to 7.90 MB.
Longer runs are needed to characterize retained memory.

One benchmark run with 16 clients and 10,000 validated replies took 1.071 s
after warm-up. Orbyte measured 9,337 requests/s, median 1.171 ms, p95 4.412 ms,
p99 8.088 ms, CPU 1,250 ms and lifetime peak RSS 135.9 MiB. Run-to-run
variation precludes a speed comparison. Linux and other Node versions await CI.

## Follow-up on 63fbcd2

The owner authorized sequential fixes and local testing without publication.
Each row includes a full Windows Node 26 run, 28 conformance tests, package
and strict TypeScript checks, release checks, a website build, a benchmark
and a 60-second soak. All final runs passed without skipped tests. The first
temporary checkout lacked the TypeScript compiler. Installing the locked
test dependencies and repeating the checks resolved that setup failure.

| Area | Change | Targeted | Full suite | Soak rounds |
| --- | --- | ---: | ---: | ---: |
| 09 HTTP | Static If-Match and If-Unmodified-Since now precede cache and range selection | 22 | 255 | 1377 |
| 07 Memory | Encode UTF-8 directly into the final response, skip HEAD body allocation | 21 | 256 | 1493 |
| 08 Cancellation | Block new middleware dispatch after abort, including error chains | 29 | 258 | 1148 |
| 13 Accessibility | Keep stage numbers in accessible names, underline inline links and align mobile button order with focus order | 6 | 258 | 1337 |

Eight retained 1 MiB ASCII GET responses showed a sampled ArrayBuffer
increase of 16 MiB before and 8 MiB after. These measurements depend on GC.
After a slow benchmark, three alternating runs per revision measured median
throughput of 3,527 requests/s at baseline and 3,463 with the engine changes.
Results overlapped. Full HTTP compliance, cancellation of running application
work, unbuffered output and real-device mobile behavior remain outside these
test results. The generated stage names were checked in HTML.
