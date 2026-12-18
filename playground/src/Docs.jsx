import { guides, project } from "../pages.js";

const reference = "https://github.com/exehassan94-ops/Orbyte/blob/main/docs/";

function Code({ children }) {
  return <pre tabIndex={0} aria-label="Example code"><code>{children}</code></pre>;
}

function Index() {
  return <>
    <h2>Build a server</h2>
    {guides.map(guide => <section key={guide.path}>
      <h3><a href={guide.path}>{guide.name}</a></h3>
      <p>{guide.description}</p>
    </section>)}
    <h2>Reference on GitHub</h2>
    <ul>
      {Object.entries({
        api: "Server and request API", configuration: "Limits and timeouts",
        "static-files": "Serve static files", https: "Configure HTTPS",
        "error-handling": "Handle errors", troubleshooting: "Troubleshoot requests",
        architecture: "Explore the HTTP engine",
      }).map(([file, label]) => <li key={file}><a href={reference + file + ".md"}>{label}</a></li>)}
    </ul>
  </>;
}

function Overview() {
  return <>
    <p>{project.developer} created Orbyte and publishes it as <a href={project.npm}>{project.packageName} on npm</a>.
      The <a href={project.repository}>Orbyte GitHub repository</a> contains the MIT-licensed engine,
      examples and tests. The server has no runtime package dependencies.</p>
    <h2>What happens when you open this page?</h2>
    <p>Render handles public HTTPS and forwards the request to Orbyte. Inside the
      server, Node.js provides the TCP socket. Orbyte reads the incoming bytes,
      parses the HTTP request line and headers, and checks message boundaries.
      Its HTTP engine works without Express, Fastify or Node’s built-in HTTP server.</p>
    <p>For this guide, the website checks the path against its public file list.
      Orbyte then sends the HTML generated at build time. You can also
      <a href="/#architecture"> follow a request through the engine</a> step by step.</p>
    <h2>What can you build?</h2>
    <p>Serve a directory of static files or build a JSON API. For example, a
      <a href="/docs/routing/"> route with a path parameter</a> can read an item ID
      from a URL, while <a href="/docs/middleware/">middleware</a> can check a
      request body before your handler runs.</p>
    <h2>Try the server locally</h2>
    <p>Use Node.js 22 or later and install the package in your project directory.</p>
    <Code>npm install orbyte-server</Code>
    <p><a href="/docs/getting-started/">Build your first HTTP endpoint</a> and check its response.</p>
  </>;
}

function Start() {
  return <>
    <h2>Install the package</h2>
    <p>Use Node.js 22 or later. In a new project directory, run these commands.</p>
    <Code>{`npm init -y
npm install orbyte-server`}</Code>
    <h2>Create a health endpoint</h2>
    <p>Save this file as <code>app.mjs</code>. The extension lets Node.js load the file as an ES module.</p>
    <Code>{`import { createServer } from "orbyte-server";

const app = createServer();
app.get("/health", (req, res) => res.json({ status: "ok" }));

await app.listen(8080);
process.once("SIGINT", () => app.close());`}</Code>
    <h2>Check the response</h2>
    <p>Run <code>node app.mjs</code> and visit <code>http://127.0.0.1:8080/health</code>.
      Expect HTTP 200 and <code>{'{"status":"ok"}'}</code>. The root path returns 404 because
      the only registered route is <code>/health</code>. Press Ctrl+C to stop the server.</p>
    <p>Next, <a href="/docs/routing/">add a route with a path parameter</a>.</p>
  </>;
}

function Routing() {
  return <>
    <h2>Read parameters and query values</h2>
    <p>Insert these handlers before <code>app.listen</code> in the <a href="/docs/getting-started/">starter server</a>.</p>
    <Code>{`app.get("/items/:id", (req, res) => {
  res.json({ id: req.params.id, tags: req.query.getAll("tag") });
});
app.get("/items/latest", (_, res) => res.redirect("/items/42"));`}</Code>
    <p>Restart the server and open <code>/items/42?tag=tcp&amp;tag=http</code>.
      The response is <code>{'{"id":"42","tags":["tcp","http"]}'}</code>.
      Use <code>getAll</code> to keep both values for the same query key.</p>
    <h2>Choose the matching route</h2>
    <p>For GET, the exact path <code>/items/latest</code> wins over the parameter route.
      The browser follows the redirect to <code>/items/42</code>. A POST to that path
      returns 405 because this example only registers GET handlers.</p>
    <p>Validate decoded parameters before using them. Never treat an ID as a trusted file path.</p>
    <p>Next, <a href="/docs/middleware/">handle a JSON request body</a>.</p>
  </>;
}

function Middleware() {
  return <>
    <h2>Limit the request body</h2>
    <p>In the <a href="/docs/getting-started/">starter server</a>, change the import to
      {" "}<code>{'import { createServer, json } from "orbyte-server";'}</code>.
      Add this route before <code>app.listen</code>.</p>
    <Code>{`app.post("/items", json({ limit: 2048 }), (req, res) => {
  if (!req.is("application/json")) return res.empty({ status: 415 });
  const name = req.body?.name;
  if (typeof name !== "string" || !name.trim()) {
    return res.empty({ status: 422 });
  }
  res.json({ name: name.trim() });
});`}</Code>
    <h2>Try a POST request</h2>
    <p>Restart the server. Save this client as <code>check.mjs</code> and run <code>node check.mjs</code> in another terminal.</p>
    <Code>{`const response = await fetch("http://127.0.0.1:8080/items", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "Orbit", extra: true }),
});
console.log(response.status, await response.text());`}</Code>
    <p>Expect 200 and <code>{'{"name":"Orbit"}'}</code>. The handler only echoes validated
      fields and stores nothing. Malformed JSON returns 400. A JSON payload over 2,048 bytes returns 413.</p>
    <p>The HTTP parser buffers the body before middleware runs.
      Set <a href={reference + "configuration.md"}>the server body limit</a> separately.</p>
  </>;
}

const content = {
  [project.overview]: Overview,
  "/docs/": Index, "/docs/getting-started/": Start,
  "/docs/routing/": Routing, "/docs/middleware/": Middleware,
};

export function Docs({ page, trail }) {
  const Article = content[page.path];
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><div className="wrap bar">
      <a className="brand" href="/" aria-label="Orbyte home">
        <img src="/assets/brand/mark.svg" width="54" height="36" alt="" />ORBYTE
      </a>
      <a href="/#examples">Examples</a>
    </div></header>
    <main className="manual wrap" id="main">
      <nav aria-label="Breadcrumb">{trail.map(({ path, name }) =>
        path === page.path ? <span key={path} aria-current="page">{name}</span> :
          <a key={path} href={path}>{name}</a>)}</nav>
      <h1>{page.path === "/docs/" ? "Orbyte documentation" : page.title.split(" | ")[0]}</h1>
      <p>{page.description}</p>
      <Article />
    </main>
  </>;
}
