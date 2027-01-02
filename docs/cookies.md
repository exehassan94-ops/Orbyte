# Cookie parser development status

Phase 1 adds an internal, dependency-free parser in
`src/http/cookies/parser.js`. It is not a package export and is not yet
connected to requests. `req.cookies`, `req.getCookie`, `res.cookie` and
`res.clearCookie` are not implemented. Serialization remains Phase 2.

## Internal contract

`parseCookies(fields)` accepts an array of Cookie field strings in arrival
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

The null prototype makes __proto__, constructor and prototype ordinary own
keys. Freezing prevents collection mutation. Values remain untrusted strings.
Errors contain fixed diagnostic text without cookie contents.

## Limits and compatibility

The HTTP parser already enforces maxHeaderBytes (16,384 by default) and
maxFields (100 by default) before application dispatch. The cookie parser
does not change those limits, header storage, trailers or framing. It accepts
the ordered array from `request.headers.get("cookie")`; no fields are
comma-joined. Cookie trailers remain prohibited by the HTTP parser.

Processing and result storage grow linearly with supplied input. There is no
global cache, no implicit input conversion and no additional fixed header
limit. Direct internal callers are responsible for supplying bounded input.
Normal requests incur no cookie parsing yet; lazy integration is Phase 3.

## Verification

Run `node --test tests/protocol/cookie-parser.test.js` and `npm test`.
Tests cover multiple and repeated fields, every split of a real HTTP request,
2,000 pairs within the exact header-byte boundary, malformed pairs, quotes,
controls, percent decoding, prototype keys and unexpected types. A fixed seed
drives 2,000 malformed strings plus 2,000 valid encoded-value round trips.
These bounded checks are regression evidence, not a comprehensive security
assessment. No external services or third-party parser implementations are used.
