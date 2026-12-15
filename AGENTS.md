# Orbyte — Agent Instructions

## Source of Truth

Read the complete `README.md` before performing any development task. It contains the project architecture, requirements, roadmap, and design guidelines.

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
- Follow the UI design requirements specified in README.md.
- Never use purple, violet, blue, gradients, or radiant/glowing visual effects in the UI.
- Update documentation as functionality evolves.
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