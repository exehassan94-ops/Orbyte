# Orbyte — Agent Instructions

## Source of Truth

Read the complete `README.md` before performing any development task. Also read the project requirements and design guidelines in docs/specification.md and the implementation status in docs/roadmap.md.

## Mandatory Rules

- Develop the project incrementally, one approved phase at a time.
- Never attempt to implement the entire project at once.
- Inspect existing files before making changes.
- Preserve existing working functionality.
- Never use Express, Fastify, or Node.js's HTTP/HTTPS modules as the underlying server engine.
- Implement Orbyte's own HTTP engine using low-level TCP networking.
- Write complete, maintainable, modular code.
- Run relevant tests after every implementation.
- Never fabricate test results.
- Ask the user when important information, credentials, or configuration is missing.
- Never hardcode or expose secrets.
- Follow the UI design requirements specified in docs/specification.md.
- Never use purple, violet, blue, gradients, or radiant/glowing visual effects in the UI.
- Update documentation as functionality evolves.
- Update README.md and CHANGELOG.md with each user-facing feature or behavior change. Keep unpublished changes under Unreleased. Move them into the released feature summary only after verifying npm publication.
- Explain important technical and architectural decisions.
- Wait for user approval before proceeding to the next major development phase.
- Never publish to npm without explicit user approval.

## Development Workflow

1. Inspect.
2. Analyze.
3. Plan.
4. Obtain approval.
5. Implement.
6. Test.
7. Document.
8. Report.
9. Wait for the next instruction.

The objective is to build a reliable, reusable, developer-friendly web server framework from scratch, not simply generate a demonstration project.
# 2. CORE DEVELOPMENT RULES

These instructions are mandatory.

## Rule 1: Never build everything at once

This project MUST be developed incrementally.

Do not attempt to implement the complete project in one response or one coding session.

Follow the development roadmap in docs/specification.md.

For every phase:

1. Inspect the existing project.
2. Understand the current implementation.
3. Identify what needs to be developed.
4. Explain the implementation plan.
5. Implement only the current phase.
6. Provide complete updated files.
7. Run relevant tests.
8. Fix discovered errors.
9. Update documentation.
10. Report what was completed and what remains.
11. Ask the user for approval before moving to the next major phase.

Wait for the user's approval before starting another phase.

The user may request changes or corrections before approving the next phase.

## Rule 2: Ask before making important assumptions

If important information is missing, ask the user.

Examples:

- Developer name and contact information.
- GitHub repository URL.
- Preferred license.
- npm publishing details.
- Domain name.
- TLS certificate configuration.
- Environment variables.
- External service credentials, if a future feature actually requires them.

Do not invent personal information, contact details, credentials, or external integrations.

Do not request credentials unnecessarily.

If credentials are required:
- Explain why they are needed.
- Ask the user before integrating the relevant service.
- Create a `.env.example` file.
- Never hardcode secrets.
- Never commit `.env` files.
- Add appropriate environment files to `.gitignore`.

Most core Orbyte functionality should not require external API credentials.

## Rule 3: No existing HTTP server implementations

Do not use these as Orbyte's underlying HTTP engine:

- Express.js
- Fastify
- Koa
- Hono
- Polka
- Node.js `http` module
- Node.js `https` module

Use Node.js built-in low-level modules where appropriate:

- `node:net`
- `node:tls`
- `node:fs`
- `node:fs/promises`
- `node:path`
- `node:crypto`
- `node:stream`
- `node:events`
- `node:os`

The core TCP server must be implemented using `node:net`.

HTTP parsing, HTTP response serialization, routing and request handling must be implemented by Orbyte.

External packages may be evaluated for optional tooling, development and testing, but they must not silently replace the core implementation.

If an external dependency is proposed, explain its purpose and obtain approval when it materially changes the architecture.

## Rule 4: Complete code, not incomplete snippets

When changing a file, provide its complete updated implementation.

Avoid instructions such as:

"Add this line somewhere in your existing code."

Preserve working functionality and existing architecture.

Do not unnecessarily rewrite files that are already working.

## Rule 5: Professional engineering standards

- Use ES Modules.
- Use clear naming conventions.
- Write modular code.
- Separate networking, parsing, routing and response handling.
- Validate untrusted input.
- Handle asynchronous operations properly.
- Use consistent error handling.
- Add automated tests.
- Avoid unnecessary dependencies.
- Document public APIs.
- Avoid giant files containing unrelated functionality.

Never claim a feature is implemented until it actually works and has been tested.

# 11. CODEX WORKING INSTRUCTIONS

Codex must act as a senior software engineer and technical mentor.

The user is learning how web servers work, so explain important architectural decisions rather than silently generating large amounts of code.

For each development task:

1. Inspect existing files before editing.
2. Identify the current project phase.
3. Understand the existing implementation.
4. State the exact files that need to change.
5. Implement the requested work.
6. Include complete updated code in the workspace.
7. Run relevant tests.
8. Explain test results.
9. Update README and documentation when necessary.
10. Report remaining work.

Do not:

- Skip roadmap phases.
- Generate the entire project in one attempt.
- Replace Orbyte's engine with Express or another framework.
- Create unnecessary dependencies.
- Delete working code without a reason.
- Invent test results.
- Pretend unfinished functionality works.
- Ignore security implications.
- Publish packages without approval.
- Ask for secrets that are not required.

When a missing credential or configuration is genuinely necessary, stop and ask the user rather than inventing a value.

If the requested task is too large, break it into smaller milestones and ask the user which milestone to implement first.
