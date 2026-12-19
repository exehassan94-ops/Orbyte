# Security policy

## Supported versions

Orbyte is in preview. Use the latest published 0.x release for security
fixes. Older previews have no separate maintenance branch. Reports affecting
the current `main` branch are also welcome.

## Report a vulnerability

Email [A. Obaid](mailto:exehassan62@gmail.com) privately with the subject
**Orbyte security report**. Keep details out of public issues, pull requests
and discussions while the report is being assessed.

Include the Orbyte version or commit, Node.js version, operating system,
affected feature, expected and actual behavior, and potential impact.
If possible, provide a minimal reproduction using a local test application.
Remove credentials, private keys, personal data and production logs.

Only test systems you own or have permission to test. Coordinate disclosure
with the maintainer before publishing technical details.

## Independent review scope

An independent assessment is pending. A reviewer outside the implementation
team should record the exact commit, environment, scope and exclusions, then
review the documented security controls and supporting test evidence in an
isolated checkout. Use synthetic data and local fixtures only.

| Control | Evidence to review |
| --- | --- |
| Request framing, limits and connection cleanup | [Conformance](docs/conformance.md) and [configuration](docs/configuration.md) |
| Static path isolation and file integrity | [Static file policy](docs/static-files.md) and [security tests](tests/security/) |
| Error disclosure, logging and transport | [Errors](docs/error-handling.md) and [TLS](docs/https.md) |
| Dependency and release controls | [CI](.github/workflows/tests.yml) and [release checks](docs/release.md) |

Deliver findings privately with severity, evidence and remediation guidance.
Track each accepted finding through a regression test and independent retest.
Record remaining limitations and the reviewed revision before publishing any
assessment summary.
