# Website audit for v0.3.0

## Availability and search (02, 14)

Read-only HTTPS checks on [the static site](https://orbyte-server.onrender.com/)
returned 200 directly for all six sitemap pages. Each HTML response matched
the local build after normalizing line endings. The verification response
matched Google's exact text. Robots, CSS, JavaScript, favicon and social
image returned 200 with the expected media types. An unknown document
returned 404. These checks establish reachability, not Google indexing.

Run `node --test tests/integration/playground.test.js` after installing
playground dependencies to repeat the local crawl, link, metadata, structured
data, security header and alias checks. The public HTML alone cannot identify
the deployed commit.

## Frontend (13)

In desktop Edge, selecting Examples changed the live URL to `/#examples`.
Selecting JSON replaced the visible `res.text` example with `res.json`.

The homepage hydrates React. Documentation renders without client scripts.
The menu handles Escape and restores focus. The pointer effect respects
reduced motion. The passive scroll listener reads at most three section
positions per update. No measured slowdown justifies replacing it yet.

The source favicon is 603,331 bytes at 1254 × 1254. Before changing it,
compare smaller variants at browser tab sizes and investigate the different
live checksum. Browser profiling, mobile overflow, screen reader navigation,
keyboard interaction, clipboard behavior and layout shifts remain unverified.

## Release consistency (16)

The README and package manifest identify v0.3.0 and the static site.
`npm view orbyte-server@latest version homepage` returned 0.3.0 with
the legacy homepage. The repository already has the corrected URL.
Recheck the registry after the next authorized publication. No release
or deployment is required for the local audit.
