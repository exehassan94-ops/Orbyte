import { createServer } from "orbyte-server";

const app = createServer({ port: Number(process.argv[2] ?? 8080) });

app.get("/", (_, res) => res.html(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Orbyte · Routing</title>
<style>
  body { max-width: 40rem; margin: 12vh auto; padding: 0 5%; background: #111110; color: #f5f3ed; font: 17px/1.6 system-ui; }
  h1 { letter-spacing: -.04em; }
  a { color: #e4c88e; font-family: monospace; overflow-wrap: anywhere; }
  p { color: #bdbbb5; padding-block: 1rem; border-top: 1px solid #373632; }
</style>
<main>
  <h1>Orbyte routing</h1>
  <p><a href="/users/me">/users/me</a><br>The exact path wins over the user ID pattern.</p>
  <p><a href="/users/42">/users/42</a><br>Capture a user ID from the path.</p>
  <p><a href="/users/42/posts/7?tag=tcp&amp;tag=http">/users/42/posts/7?tag=tcp&amp;tag=http</a><br>Read two path parameters and both query values.</p>
</main>
</html>`));

app.get("/users/:id", (req, res) => res.json({ id: req.params.id }));
app.get("/users/me", (_, res) => res.json({ profile: "current" }));
app.get("/users/:id/posts/:postId", (req, res) => {
  res.json({ ...req.params, tags: req.query.getAll("tag") });
});

// Echo the request body without storing it.
app.post("/echo", (req, res) => res.json({ message: req.body.toString("utf8") }));

await app.listen();
process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
