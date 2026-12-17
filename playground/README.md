# Orbyte introductory website

From the repository root, run the following commands.

```sh
npm --prefix playground ci
node playground/server.js
```

Repeat the install only after a lockfile change or on a fresh checkout. Open
[localhost on port 3000](http://127.0.0.1:3000/). Append a port to change it.
Use Ctrl+C to stop the server. Restart after editing files because Orbyte
checks static assets against its startup inventory. The quick-start examples
use port 8080 independently.

The website has its own package and lockfile. Local startup runs `build.js` to
pre-render the React components in `src/` and bundle the client for hydration.
Orbyte serves only `dist/`. Run `npm --prefix playground run build` for a
standalone build. Edit the components, CSS and SVG sources, never the output.

The hero scatters text within reserved areas on wide screens and uses a
stacked layout on smaller screens. The cursor ring and trailing dots are
enabled for mouse input with fine pointer and hover support. Reduced motion
disables the cursor effect and server animation.

Edit the `developer` object in [App.jsx](src/App.jsx) to change the public
name, email or phone number. These details appear in the public repository,
generated HTML and JavaScript bundle. Run
`node --test tests/integration/playground.test.js` to check the contact links,
navigation and assets through Orbyte's HTTP engine.

## Render free web service

The repository's [Render Blueprint](../render.yaml) defines one Free Node
web service. Use the repository root as the working directory so the
website can import Orbyte's engine from `src/`. The build installs the
locked website dependencies, including the build tool, and generates
`playground/dist/`. No database, disk or custom domain is required.

Render sets `RENDER=true` and supplies `PORT`. On Render, the start command
serves prebuilt assets on `0.0.0.0` using Orbyte. Locally it keeps the
loopback address and optional command-line port. The health check requests
`/` so a missing home page fails the check. Render handles public HTTPS.

Before creating a service, make sure the intended changes are on GitHub
and review the Blueprint preview. Use a free workspace without a payment
method and confirm the instance is **Free**. Stop if prompted for payment.
The Blueprint disables automatic service deploys. Use the assigned
`onrender.com` URL and check the home page, interactive examples and CSS
after deployment. [Free services](https://render.com/docs/free) can sleep
after 15 idle minutes and have monthly allowances.

## Website security

The website serves only the public files listed in `assets.js`. Never put
credentials in client code, public assets or build definitions. Contact
details in the footer are public. The site has no accounts, cookies,
database or write endpoints. The listener accepts zero body bytes, caps
each connection at 100 requests and applies 10-second request and idle
timeouts. These limits apply only to the website.

Render handles HTTP redirects and TLS. The site sends a one-year HSTS policy
on Render. Local previews use HTTP. The content security policy blocks
outbound script connections, form submissions and framing.

Run `npm audit`, `npm --prefix playground audit` and
`npm --prefix tests/types audit` from the repository root to check all
three lockfiles.

## Dependencies and notices

React and React DOM 19.3.1 and Scheduler 0.28.0 use the MIT license.
The build copies their licenses into `dist/notices.txt`, linked in the footer.
The MIT-licensed esbuild-wasm 0.28.2 runs only during the build. These packages
stay out of the Orbyte engine and its npm archive.

## Brand assets

| Use | Original design file | Original size |
| --- | --- | --- |
| Site logo | [orbyte-logo.png](public/assets/brand/orbyte-logo.png) | 1254 × 1254 |
| Banner | [orbyte-banner.png](public/assets/brand/orbyte-banner.png) | 2172 × 724 |
| Browser tab icon | [orbyte-favicon.png](public/assets/brand/orbyte-favicon.png) | 1254 × 1254 |

The original images remain intact. A compact [vector mark](public/assets/brand/mark.svg)
based on the logo serves as the favicon and navigation symbol. The
[server illustration](public/assets/server.svg) uses the same geometry.
