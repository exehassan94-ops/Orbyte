import manifest from "../package.json" with { type: "json" };
import published from "./published.json" with { type: "json" };

// The package manifest can describe an unpublished development candidate.
if (published.name !== manifest.name || !/^\d+\.\d+\.\d+$/.test(published.version)) {
  throw new Error("Invalid website release record");
}

export const project = {
  name: "Orbyte",
  developer: "A. Obaid",
  packageName: manifest.name,
  npm: "https://www.npmjs.com/package/" + manifest.name,
  repository: manifest.repository.url.replace(/^git\+/, "").replace(/\.git$/, ""),
  overview: "/docs/what-is-orbyte/",
};

// Editorial details stay tied to the version they describe.
const releaseDetails = new Map([
  ["0.5.0", {
    title: "Native cookies and wildcard routes",
    summary: "adds native cookies, wildcard routes and static directory mounts.",
    description: "Read, set and clear cookies with built-in helpers. Match terminal wildcards, mount static directories and configure read deadlines and per-IP connection limits.",
  }],
  ["0.4.0", {
    title: "Modular routers",
    summary: "adds a public Router() for modular routes and nested mounting.",
    description: "Group routes and middleware in a Router, nest routers and mount them with app.use(prefix, router) on the same resolver as app routes.",
  }],
  ["0.3.1", {
    title: "Static files, cancellation and memory",
    summary: "improves static file requests, cancellation and response memory use.",
    description: "Orbyte checks file preconditions before serving ranges, stops middleware dispatch after cancellation and reduces copying for UTF-8 responses.",
  }],
]);

export const release = {
  title: "Orbyte server",
  summary: "is the latest release on npm.",
  description: "See what changed in this release.",
  ...releaseDetails.get(published.version),
  tag: "v" + published.version,
  npm: project.npm + "/v/" + published.version,
  notes: project.repository + "/releases/tag/v" + published.version,
};

export const home = {
  path: "/", name: "Orbyte",
  title: "Orbyte | JavaScript HTTP server and web framework for Node.js",
  description: "Build a JavaScript web server with Orbyte. Explore its HTTP/1.1 engine over TCP, install the Node.js package and try routing and middleware examples.",
};

export const docs = {
  path: "/docs/", name: "Documentation",
  title: "Orbyte documentation | Node.js server guides",
  description: "Start a Node.js HTTP server, match routes and handle JSON with Orbyte. Find guides, the API reference and deployment documentation.",
};

export const guides = [
  {
    path: project.overview, name: "What is Orbyte?",
    title: "What is Orbyte? | JavaScript HTTP server for Node.js",
    description: "Orbyte is a JavaScript web framework for Node.js with its own HTTP/1.1 server built on TCP sockets.",
  },
  {
    path: "/docs/getting-started/", name: "Getting started",
    title: "Build your first Node.js HTTP server with Orbyte",
    description: "Install orbyte-server with npm, start a local HTTP server in JavaScript and check a JSON response from your first GET endpoint.",
  },
  {
    path: "/docs/routing/", name: "Routing",
    title: "HTTP routing, path parameters and queries | Orbyte",
    description: "Match HTTP methods and paths in Orbyte. Read route parameters and repeated query values, and see how exact routes and automatic responses work.",
  },
  {
    path: "/docs/middleware/", name: "Middleware",
    title: "Validate JSON requests with Orbyte middleware",
    description: "Build a POST endpoint with Orbyte middleware. Limit request size, validate JSON fields and control which data appears in the response.",
  },
];

export const pages = [home, docs, ...guides];
export function breadcrumbs(page) {
  return page === home ? [home] : page === docs ? [home, docs] : [home, docs, page];
}
