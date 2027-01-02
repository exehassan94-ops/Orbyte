# Native cookies (unreleased)

The development checkout supports `req.cookies`, `req.getCookie(name)`,
`res.cookie(name, value, options?)` and `res.clearCookie(name, options?)`.
These APIs and their TypeScript declarations, including the shared
`CookieOptions` type, are absent from v0.4.0.

## Try the cookie lifecycle

**This example illustrates cookie transport only.** It accepts any nonempty
session value, including one chosen by the client. The `authenticated` field
demonstrates presence only. Never grant access based on this check. A real
application must authenticate the user, issue an unpredictable credential,
verify its validity on each request and revoke it on logout.

Save this as `cookies.mjs` next to `package.json` in the development checkout.
Run `node cookies.mjs`. The package import resolves to this checkout. The
server listens on loopback. Stop it with Ctrl+C.

```js
import { createServer } from "orbyte-server";

const app = createServer();

app.post("/login", (req, res) => {
  res.cookie("session", "example-value", {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 3600000,
  });

  return res.status(200).json({ message: "Cookie created" });
});

app.get("/session", (req, res) => {
  const session = req.getCookie("session");
  return res.json({ authenticated: Boolean(session) });
});

app.post("/logout", (req, res) => {
  res.clearCookie("session", { path: "/", secure: true });
  return res.json({ message: "Cookie cleared" });
});

await app.listen(3000);
```

### Local HTTP

In a second terminal, inspect the responses with curl (use `curl.exe` in
Windows PowerShell). The third request supplies the sample value explicitly.
This works without asking a browser to store a Secure cookie over HTTP.

```sh
curl -i http://127.0.0.1:3000/session
curl -i -X POST http://127.0.0.1:3000/login
curl -i -H "Cookie: session=example-value" http://127.0.0.1:3000/session
curl -i -X POST http://127.0.0.1:3000/logout
```

The two reads return `{"authenticated":false}` and `{"authenticated":true}`.
Login sends the first field below and logout sends the second. One hour is
3,600,000 milliseconds in the API and 3,600 seconds on the wire.

```http
Set-Cookie: session=example-value; Max-Age=3600; Path=/; HttpOnly; Secure; SameSite=Strict
Set-Cookie: session=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure
```

Each curl invocation is independent. Sending the same manual header again
after logout still gives `true` here. To test automatic storage and removal,
use local HTTPS. For a disposable plain HTTP browser demo only, omit
`secure: true` from both calls, use an unprefixed name and keep
`sameSite: "strict"`. Never use real credentials in this demo.

### Production HTTPS

Serve the entire session over [HTTPS](https.md), including login and logout.
Use a trusted certificate at Orbyte or a trusted TLS terminator. Protect the
connection to the application and prevent direct public HTTP access.
Orbyte writes the requested attributes regardless of the incoming transport.

- `httpOnly: true` prevents reads through `document.cookie`. Scripts can still
  initiate requests carrying the cookie.
- `secure: true` restricts transmission to secure connections in normal
  deployments. It does not encrypt the cookie value or enable TLS.
- `sameSite` controls cross-site delivery. Choose a policy compatible with
  your sign-in flow and enforce CSRF protection on state-changing requests.

No single flag provides complete application security. Keep credentials out
of logs and response bodies. Prefer a host-only cookie unless subdomains
must share it. See the [OWASP session management guide](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

The shorter examples below are independent route snippets. Register them on
an existing `app` before listening. The later logout snippet replaces the
demo logout route.

## Request cookies (unreleased)

Cookie parsing is built into the request API. No middleware is required.

```js
app.get("/preferences", (req, res) => {
  const theme = req.cookies.theme;
  res.json({ theme: theme === "dark" ? "dark" : "light" });
});
```

`req.cookies` returns a frozen null-prototype object. `req.getCookie(name)`
returns the same collection's value or undefined for a missing name. Names
are case-sensitive, unlike HTTP header names. The lookup requires a string;
other types throw TypeError without coercion. Empty string lookups return
undefined. Cookie values are untrusted; validate them before use.

Both APIs share one lazy cache per request. The first access reads all
current Cookie header fields in arrival order and applies the parsing policy
below. Subsequent access returns the same snapshot, even if application code
later changes or replaces req.headers. Changes made before first access are
reflected. Requests without Cookie fields receive their own frozen empty
collection. No parsed collection is shared across connections, pipelined
requests or simultaneous handlers.

The cookies property has no setter and cannot be redefined. It is
non-enumerable: object spreads and JSON serialization do not trigger cookie
parsing through this property. This does not make a request safe to log;
req.headers can still contain credentials. The raw headers Map, get(), getAll()
and is() retain their existing behavior. Cookie trailers are not read.

Helpers are available before global middleware, including for streaming
uploads before body completion. Middleware and route handlers share the
snapshot. Malformed cookie pairs are handled by the parser policy below;
HTTP header syntax and size failures still reject before handler dispatch.

### How Orbyte parses Cookie fields

The internal `parseCookies(fields)` helper accepts an array of Cookie field strings in arrival
order, or undefined for absent fields. Other types throw TypeError without
coercion. Empty input returns an empty frozen null-prototype object. Each
call creates its own collection. Input arrays and strings are unchanged.

Parsing scans semicolon-delimited pairs and splits at the first equals sign.
Additional equals signs and empty values are preserved. Only space and tab
are trimmed around names and values. Names must be nonempty ASCII HTTP
tokens and remain case-sensitive. Names are never percent-decoded.

The first valid occurrence of each name wins, including across repeated
Cookie fields. A malformed earlier pair does not reserve its name. A value
with invalid percent encoding is still valid opaque data and reserves its
name. This policy does not recover cookie scope: browsers do not send Path
or Domain attributes in Cookie fields.

A balanced outer double-quote pair is removed. Interior quotes, backslashes,
raw whitespace, commas, controls and non-ASCII bytes invalidate a value.
Semicolons always delimit pairs, even after an unmatched quote; there is no
quoted-separator or backslash-escape syntax. Invalid pairs are skipped, and
parsing resumes at the next semicolon. This intentionally conservative policy
does not claim to parse every historical browser cookie representation.

Valid values are decoded once with decodeURIComponent. Plus stays plus.
Malformed percent escapes or invalid encoded UTF-8 preserve the entire
original value rather than partially decoding it. If decoding would introduce
C0, DEL or C1 controls, the original encoded value is retained. For example,
`%252F` becomes `%2F`, `%GG` stays `%GG`, and `%0D%0A` stays `%0D%0A`.
Encoded Unicode and delimiters are returned as data. Consumers must still
validate values for their destination; decoding is not sanitization.

The null prototype makes `__proto__`, `constructor` and `prototype` ordinary own
keys. Freezing prevents collection mutation. Values remain untrusted strings.
Errors contain fixed diagnostic text without cookie contents.

### Limits and compatibility

The HTTP parser already enforces maxHeaderBytes (16,384 by default) and
maxFields (100 by default) before application dispatch. The cookie parser
does not change those limits, header storage, trailers or framing. It accepts
the ordered array from `request.headers.get("cookie")`; no fields are
comma-joined. Cookie trailers remain prohibited by the HTTP parser.

Processing and result storage grow linearly with supplied input. There is no
global cache, no implicit input conversion and no additional fixed header
limit. Direct internal callers are responsible for supplying bounded input.
Requests that never access cookies or getCookie do not parse Cookie fields.

### Parser verification

Run `node --test tests/protocol/cookie-parser.test.js` and `npm test`.
Tests cover multiple and repeated fields, every split of a real HTTP request,
2,000 pairs within the exact header-byte boundary, malformed pairs, quotes,
controls, percent decoding, prototype keys and unexpected types. A fixed seed
drives 2,000 malformed strings plus 2,000 valid encoded-value round trips.
These bounded checks are regression evidence, not a comprehensive security
assessment. No external services or third-party parser implementations are used.

## Response cookies (unreleased)

Call `res.cookie(name, value, options?)` before preparing a reply. Each call
validates and queues one cookie, returns the same response and leaves the
status unchanged. Middleware and handlers share the queue for that response.

```js
app.post("/preferences", (_, res) => {
  res.cookie("theme", "dark")
    .cookie("language", "en", { maxAge: 604800000, sameSite: "lax" })
    .status(200).json({ saved: true });
});
```

This sends two separate fields, with seven days expressed in seconds on the wire.

```http
Set-Cookie: theme=dark; Path=/
Set-Cookie: language=en; Max-Age=604800; Path=/; SameSite=Lax
```

The [attribute rules](#cookie-options-and-serialization) below apply to every
call. If validation throws, previously queued cookies remain intact. Entering
Orbyte's error middleware resets the queue. Error handlers may set fresh
cookies. Calls during or after response preparation throw, including after
a stream has been prepared.

Manual Set-Cookie fields from `setHeader` or final response options come
first. Helper cookies follow in call order, including same-name cookies at
different paths. Repeated `setHeader` calls replace only the manual value.
Supplying Set-Cookie through both manual mechanisms still throws. Arrays
in response options are copied when merging. No values are comma-joined.
Manual fields bypass the cookie helper's attribute checks. Use the helpers
for application values and never concatenate raw input into a header.

Run `node --test tests/integration/response-cookies.test.js` to check raw
TCP replies, lifecycle restrictions, malformed inputs and request isolation.

## Clearing cookies (unreleased)

Call `res.clearCookie(name, options?)` before preparing the response. It
returns `res` and queues an empty value with `Max-Age=0` and
`Expires=Thu, 01 Jan 1970 00:00:00 GMT`. The current request's cookies
remain unchanged.

Browsers identify a cookie by its name and scope. Supply the original path
(default `/`) and domain. Omit `domain` if the original cookie was host-only.
The incoming Cookie header does not supply this information. To remove
same-name cookies at several paths, call the method once per scope.

```js
app.post("/logout", (_, res) => {
  res.clearCookie("refreshToken", {
    path: "/", httpOnly: true, secure: true, sameSite: "strict",
  }).empty();
});
```

This example assumes a host-only cookie set at the root over HTTPS.
Expiring a browser cookie does not revoke a server-side credential.

The method accepts the same options as `res.cookie()`. It overrides any
`maxAge` and `expires` data values on a private copy. Accessor properties
are still rejected. Scope, flags and security prefixes are validated as
for creation. Supply `secure: true` for `__Secure-`, `__Host-` or
`sameSite: "none"`. The `__Host-` prefix also requires the root path and
an omitted domain. Each successful call appends a separate Set-Cookie
field in helper call order, even for repeated removals.

## Cookie options and serialization

Pass options as the third argument to `res.cookie()` or the second argument
to `res.clearCookie()`. In TypeScript, use a type-only import of `CookieOptions`
from `orbyte-server`. Both methods return `this` for chaining. The type requires
`secure: true` with `sameSite: "none"`. Names, scope, date validity and numeric
bounds are checked at runtime.

Pass the original string to `res.cookie()` once. For example, the value
`a+b=c; d` is sent as `a%2Bb%3Dc%3B%20d`. When the client returns that pair,
`req.getCookie(name)` yields the original string.
Pre-encoding the value would escape each percent sign again.

### Serialization details

The internal `serializeCookie(name, value, options?)` helper
returns one ASCII Set-Cookie field value without a header name or CRLF.
`validator.js` validates and normalizes a private copy before serialization.
Neither function changes application response state, performs I/O or logs data.

Names must be nonempty ASCII HTTP tokens; they are not encoded. Values must
be primitive strings. Values use encodeURIComponent, so Unicode becomes UTF-8
percent escapes and separators cannot inject attributes. Literal percent signs
are encoded too: `%0D` becomes `%250D`. C0, DEL and C1 controls and unpaired
UTF-16 surrogates are rejected, rather than encoded. There is no implicit
JSON/string conversion or customizable encoding callback.

Options must be a plain object with Object.prototype or a null prototype.
Only own data properties are accepted; getters/setters, unknown keys and
symbol keys are rejected. Non-enumerable supported data properties are read.
Undefined option values select the default. Null is not a default. User-defined
Proxy traps can execute arbitrary application code; this is not a sandbox for
untrusted JavaScript objects.

| Option | Accepted value and output |
| --- | --- |
| `path` | Absolute ASCII path; defaults to `/`. Controls, semicolons and trailing spaces are rejected. Interior ASCII spaces are preserved. Encode non-ASCII path components before supplying them. |
| `domain` | ASCII DNS labels, 1–63 characters each and at most 253 characters total after removing one leading dot. Letters, digits and interior hyphens are accepted. Lowercased on output; trailing dots, empty labels, ports and Unicode are rejected. Supply international names as ASCII punycode. Omitted by default. |
| `maxAge` | Nonnegative safe integer milliseconds. Output is `Math.floor(maxAge / 1000)` seconds. Zero and durations below 1,000 ms produce `Max-Age=0`. Negative, fractional, infinite, NaN and unsafe integers are rejected. Omitted by default. |
| `expires` | Valid Date with UTC year 1601–9999. Output uses UTC with seconds precision. Overridden Date methods are not called. Strings and numeric timestamps are rejected. Omitted by default. |
| `httpOnly`, `secure` | Booleans; true emits the flag, false or undefined omits it. |
| `sameSite` | Lowercase `strict`, `lax` or `none`, emitted as Strict, Lax or None. None requires `secure: true`. Omitted by default. |

If both maxAge and expires are supplied, both are validated and emitted;
Max-Age takes precedence in supporting browsers. The serializer does not
silently clamp a valid lifetime. Browser persistence policies may shorten it.
No automatic Expires value is computed from maxAge, so serialization does not
depend on the current clock.

Names beginning with `__Secure-` require Secure. Names beginning with `__Host-`
require Secure, Path=/ and no Domain. The checks also cover mixed-case prefix
variants while preserving the original name spelling. The default Path=/ meets
the Host path requirement. Cookie names otherwise remain case-sensitive.

Output order is name/value, Max-Age, Domain, Path, Expires, HttpOnly, Secure,
SameSite, omitting absent attributes. Input options and Dates are not modified.
Response options accept the returned string or an array of strings and
the HTTP serializer writes separate Set-Cookie lines, including when Expires
contains a comma. Cookie values must never be comma-joined.

Validation failures use TypeError for invalid types, syntax or security
combinations and RangeError for invalid maxAge or Date ranges. Diagnostic
messages do not interpolate cookie names, values or option keys. The default
[application error handler](error-handling.md) returns a generic 500 for an
uncaught validation failure before preparation. A caught error leaves
previously queued cookies in place. Avoid sending a partial update when
several changes need to succeed together.

## Serialization limits and standards

The serializer omits Partitioned, Priority, signing and
encryption. It does not establish domain ownership, check the public suffix
list or verify the request used HTTPS. Secure cookies require an appropriate
secure deployment; setting the flag alone does not establish transport security.
For local HTTP development, do not require a Secure-prefixed cookie. HttpOnly,
Secure and SameSite are individual controls, not complete authentication or
CSRF protection.

Domain validation is syntactic. Browser scope rules, size/count limits and
retention policies still apply. No new response size cap is imposed here;
applications must bound supplied values. Serializing a cookie does not prove
that a browser will store or return it.

The protocol references are [RFC 6265](https://www.rfc-editor.org/rfc/rfc6265)
and its successor [RFC 10025](https://www.rfc-editor.org/rfc/rfc10025.html).
This implementation uses a conservative subset and does not claim complete
standards compliance or uniform browser behavior.

Run `node --test tests/protocol/cookie-serializer.test.js` for serializer
checks, including local raw TCP responses, attribute injection, prefix rules,
type coercion, boundary values, 3,000 deterministic malformed option sets and
1,000 candidate Unicode round trips (surrogate code points are skipped).

## Request integration verification

Run `node --test tests/integration/request-cookies.test.js` and `npm test`.
Checks cover lazy access, stable snapshots, unchanged header APIs, read-only
collections, missing and malformed cookies, 16 overlapping requests, sequential
keep-alive reuse, pipelining, streaming uploads and header-limit rejection.
A fixed seed drives 128 malformed Cookie fields through a local TCP pipeline.

## Phase 6 security and protocol review

The review covered the implementation at `3ebd23b`, from HTTP field parsing
through request snapshots, validation, serialization, response preparation
and error recovery. No runtime change was needed for the cases reviewed.

- The parser advances through semicolon-delimited pairs before decoding.
  The first valid occurrence wins. Prototype-like names remain ordinary keys
  on a frozen null-prototype object. Applications should use the same duplicate
  policy wherever they make decisions about a request.
- Validation rejects controls and unsafe attributes before enqueueing a field.
  Writes and deletions enforce the same prefix constraints. The HTTP writer
  keeps fields separate, including expiration dates containing commas.
- Lazy snapshots and pending fields belong to individual requests and replies.
  Tests cover overlapping requests, connection reuse, late writes, streaming
  and error recovery. Uncaught validation errors produced empty 500 responses
  under the default error policy. Captured diagnostics omitted the test value.
- Header limits apply before cookie parsing. A dense field with 2,001 pairs
  fit the configured 16,384-byte header block. One extra byte or a 101st
  field triggered 431 before dispatch. The field limit counts headers, not
  cookie pairs. Raising the byte limit increases potential per-request work.

Run `node --test tests/security/cookies.test.js` to repeat the boundary and
diagnostic checks, all 80 casing variants of the two supported prefixes,
and 128 seeded round trips over four local TCP pipelines. Run `npm test`
for the full suite, including the parser and serializer fuzz cases.

These bounded checks do not measure peak heap usage or establish browser
interoperability. Applications must bound outgoing cookie counts and sizes,
validate manually supplied Set-Cookie fields and keep sensitive values out
of their own errors and logs.