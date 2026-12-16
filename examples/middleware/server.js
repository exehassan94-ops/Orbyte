import { createServer, cors, json, logger } from "orbyte-server";

const app = createServer({ port: Number(process.argv[2] ?? 8080) });
app.use(logger(), cors({ origins: ["https://app.example"] }));

app.get("/", (_, res) => res.text("POST JSON to /messages with a text field."));

function requireText(req, res, next) {
  if (typeof req.body?.text !== "string" || !req.body.text.trim()) {
    return res.status(422).json({ error: "Expected a nonempty text field" });
  }
  return next();
}

app.post("/messages", json({ limit: 4096 }), requireText, (req, res) => {
  res.json({ echo: req.body.text });
});

app.onError((error, req, res, next) => {
  res.status(500).json({ error: "Request failed" });
});

await app.listen();
process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
