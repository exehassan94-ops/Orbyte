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
