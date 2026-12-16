# Contributing to Orbyte

Read the [project specification](README.md) and [architecture](docs/architecture.md)
first. Keep a change focused on one approved roadmap milestone. Discuss
architectural changes and new dependencies before introducing them.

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
