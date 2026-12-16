# Contributing to Orbyte

Read the [project specification](docs/specification.md) and [architecture](docs/architecture.md)
first. Keep a change focused on one approved roadmap milestone. Discuss
architectural changes and new dependencies before introducing them.

Report vulnerabilities privately using the [security policy](SECURITY.md).

## Local workflow

1. Follow [installation](docs/installation.md) and run `npm test` for a baseline.
2. Reproduce the issue with a focused test. For example, run
   `node --test tests/protocol/request-parser.test.js` for parser changes.
3. Make the smallest complete change and run the relevant tests again.
   Update the [developer guides](README.md#developer-guides) and examples
   whenever behavior changes.
4. Run `npm test` and `git diff --check`. Review the diff and untracked files.
   Keep private keys, environment files and generated output out of commits.
5. Describe the behavior, motivation, test results and remaining limits in
   the pull request. Include reproduction steps for fixes. For performance
   work, report comparable before and after runs of `npm run benchmark`.

## Dependency license review

Before adding or upgrading a dependency, review the exact versions of direct
and transitive packages, including development tools. Check the distributed
license text and notices for compatibility with Orbyte's MIT distribution and
the intended use. Apply the same review to copied code, fonts and artwork.
Leave material with unclear or incompatible terms out until resolved.

Preserve original copyright headers, licenses and required attribution.
Include any required notices with every affected distribution, including
the npm archive and website where applicable. Verify their contents in the
installed package and public files. Record the version, license, review
outcome and notice locations in the change. Only then add the reviewed
lockfile entries to the license check in `tests/foundation.test.js`.

## TypeScript test tools

Run `npm --prefix tests/types ci --ignore-scripts` and `npm run test:types`
after changing public exports or declarations. The isolated test project
uses TypeScript 5.9.3 (Apache-2.0), @types/node 22.18.12 (MIT) and
undici-types 6.21.0 (MIT). These licenses permit local and CI testing.
The tools are excluded from the Orbyte distribution. Preserve
`typescript/LICENSE.txt`, `typescript/ThirdPartyNoticeText.txt` and both
type packages' `LICENSE` files under `tests/types/node_modules`.

## Engineering conventions

Use ES modules, explicit relative file extensions, two spaces, kebab-case
filenames, camelCase functions and PascalCase classes. Keep transport,
parsing, serialization and application logic independent. Orbyte owns its
HTTP engine. The benchmark's separate reference process is isolated from it.

Write tests with `node:test` and `node:assert/strict`. Cover failures as well
as success. Use loopback with port 0, close listeners and clients, and
clean up temporary files. Exercise fragmented and consecutive messages for
protocol changes. Review [development conventions](docs/architecture.md#development-conventions)
for details. Package publication requires separate explicit approval.
