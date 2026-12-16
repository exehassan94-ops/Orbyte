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

The website has its own package and lockfile. Startup runs `build.js` to
pre-render the React components in `src/` and bundle the client for hydration.
Orbyte serves only `dist/`. Run `npm --prefix playground run build` for a
standalone build. Edit the components, CSS and SVG sources, never the output.

The hero scatters text within reserved areas on wide screens and uses a
stacked layout on smaller screens. The cursor ring and trailing dots are
enabled for mouse input with fine pointer and hover support. Reduced motion
disables the cursor effect and server animation.

Replace the clearly labeled sample contact details in `src/App.jsx`
before public deployment. Run `node --test tests/integration/playground.test.js`
to check the website through Orbyte's HTTP engine.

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
