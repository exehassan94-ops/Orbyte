# Release checks

The [repository](https://github.com/exehassan94-ops/Orbyte) is public.
The [website](https://orbyte-server.onrender.com/) uses Render Static Sites. Deployments are manual. The first npm preview is
`orbyte-server@0.1.0`. Only the root package is intended for npm.
Keep the React playground private.

## Phase 12 results for v0.1.0

On 2026-12-16, all 157 tests passed with zero skips on Windows x64 using
Node 22.24.0, 24.24.0 and 26.15.0. The suite included curl and the three
security regression areas below. In earlier browser checks, Chrome and Edge loaded the
static example and displayed the expected byte counts for all four assets.
The isolated package check passed with npm 11.21.3 on Node 26.15.0.
The dry run listed 33 files. The engine has no runtime dependencies.
The playground audit reported zero known vulnerabilities.
These checks cover the listed versions and environment only.

## Verify a candidate

Run `npm run check:release` before tagging. Keep the README current release
and website on the last published version while preparing a candidate.
Once npm latest and a public, stable GitHub release are available, fetch tags
and run `npm run check:release -- --record-published`. This checks local and
remote tags, the tagged manifest, npm latest and the GitHub release before
writing `playground/published.json`. Update the README release and notes link,
then run `npm run check:release -- --published` to verify without writing.
Commit both files together and rebuild the website. These checks compare
metadata only. They do not publish packages or verify artifact identity.

1. Follow [installation](installation.md). Record the OS, Node version and
   npm version. Run `npm test` and investigate failures or skipped checks.
   Include the supported minimum Node 22 in compatibility testing.
2. Run `node --test tests/integration/curl.test.js` with curl installed.
   Confirm HTTP/1.1 reuse, HEAD, POST and rejection of malformed requests.
3. Run `node examples/static-files/server.js`. In Chrome and Edge, open
   [the example](http://127.0.0.1:8080/). Check that CSS, JavaScript and
   the SVG load and all four rows show MIME types and byte counts. Refresh
   the table, then stop the listener with Ctrl+C.
4. Run `npm run test:package`. The check creates a local archive, inspects
   the file list, installs it offline into a fresh temporary project with
   lifecycle scripts disabled and exercises the public exports over loopback.
   It checks that deep imports fail and that shutdown leaves zero active
   connections. The temporary project and archive are removed afterward.
5. Run `npm --prefix tests/types ci --ignore-scripts` and `npm run test:types`.
   This repeats the package check and compiles a strict TypeScript consumer
   against the installed archive. The build tools stay in the test project.
6. Inspect `npm pack --dry-run --ignore-scripts`. Expect runtime JavaScript,
   the public declaration file `src/index.d.ts`,
   package metadata, README and the [MIT license](../LICENSE). The package
   check verifies the installed license text and MIT identifier. Keep tests,
   examples, benchmark code, keys, environment files and website assets out.
   Verify that the README links to the online guides for archive users.

## Reliability checks

Run `npm run test:soak -- 180` on an idle machine or use
`npm run test:soak -- 1800` for a 30-minute CI run. After 20 warmup rounds,
each round sends 48 parallel keep-alive GETs and verifies a 64 KiB streamed
download on a fresh connection, then waits 25 ms. Each JSON log line records
elapsed milliseconds, rounds, tracked connections and memory in bytes.
After forced GC, growth of 16 MiB or more over baseline in heap use,
external memory or ArrayBuffers fails the check. These counters overlap.
Samples run every 15 seconds (quarter intervals for runs below a minute)
and at completion. Only the persistent clients and at most one closing
download may remain at each sample. Shutdown must leave zero connections.
The client and server share a process. A passing run cannot exclude slower
leaks or isolate allocation sources. RSS is diagnostic only.

### Historical v0.3.0 measurements with empty responses

Windows x64, Node 26.15.0, TCP loopback, default limits. The 60 s and 180 s
runs completed 1,681 and 5,038 measured rounds respectively. In the longer
run heap use fell from 8.33 to 7.91 MB and ArrayBuffers rose from 0.28 to
0.52 MB. RSS rose from 71.6 to 120 MB. Working set samples every 15 seconds
peaked at 142.5 MB then settled near 120 MB. Longer production workloads
may differ. RSS is recorded separately from the heap threshold.

`npm test` includes 24 simultaneous trusted TLS handshakes, stalled readers,
upload limits and graceful shutdown. Run `npm run benchmark` separately.
The benchmark warms up with 2,000 requests before measuring 10,000 GETs.
It stops on invalid or incomplete replies. Median, p95 and p99 measure
request latency. Node server processes also report event-loop p99, CPU
time during measurement and lifetime peak RSS including warm-up. Use
`npm run test:soak` to compare memory before and after sustained traffic.

With 16 clients and 10,000 requests the final local sample reached 14,190
requests/s with p95 of 2.932 ms versus 13,356 and 2.734 ms at P2.
Single runs cannot establish a performance change.

## Test coverage

- [Security regressions](../tests/security/hardening.test.js) cover transport
  logger failures, handler deadlines, disconnect cancellation and static
  file replacement. Check that application I/O honors cancellation and
  deploy static assets from a trusted read-only tree.

- [Large uploads](../tests/integration/large-body.test.js) check simultaneous
  fixed-length and chunked 1 MiB requests, byte integrity, a following request
  on each connection and rejection of a one-byte overrun.
- [Reliability tests](../tests/performance/reliability.test.js) check fragmented
  input, concurrent ordered responses, stalled downloads and file cleanup.
- [File streaming](../tests/integration/file-stream.test.js) covers slow clients,
  early EOF, resets, HEAD and handler errors.
- [Security tests](../tests/security/) cover TLS, filesystem boundaries,
  malformed requests and ambiguous HTTP framing.

## Version policy

Use `MAJOR.MINOR.PATCH`. During `0.x` development, increment the minor number
for breaking API changes or new features and the patch number for compatible
fixes. Document migration steps for breaking changes. Reserve `1.0.0` for
an explicitly approved stable API. From then on, increment major for breaking
changes, minor for compatible features and patch for compatible fixes.
Keep the manifest and lockfile versions aligned.

## Registry checks

On 2026-12-16, npm listed `orbyte-server@0.1.0` as `latest`. The published
checksum matched the tested archive. A fresh install from the public registry
served the expected HTTP 200 response.

- Check `npm view orbyte-server version dist-tags --registry=https://registry.npmjs.org`.
- Review the [release notes](../CHANGELOG.md) for the target version.
- Push the reviewed documentation before release so the online links resolve.
  After any version change, repeat the checks against the exact candidate.
  Publishing requires separate, explicit approval.
