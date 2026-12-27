import { Readable } from "node:stream";
import { Router, createServer, createStaticHandler, cors, json, logger, type Handler } from "orbyte-server";

const app = createServer({ port: 0, limits: { maxBodyBytes: 1024 } });
createServer({ streamBodies: true }).post("/upload", async (req, res) => {
  let bytes = 0;
  if (req.stream) for await (const part of req.stream) {
    bytes += part.length;
    part.readUInt8(0);
    // @ts-expect-error Stream bytes are not text.
    part.toUpperCase();
  }
  res.json({ bytes });
});
async function* chunks() {
  yield "a";
  yield Uint8Array.of(98);
  yield Buffer.from("c");
}
app.get("/stream", (_, res) => res.stream(chunks(), {
  status: 200, length: 3, headers: { "Content-Type": "text/plain" },
}));
app.get("/readable", (_, res) => res.stream(Readable.from(["a", "b"])));
const trace: Handler = async (req, res, next) => {
  res.setHeader("X-Method", req.method);
  await next();
};
app.use(trace, cors({ origins: ["https://example.com"] }), logger({
  write({ route }) { route?.toUpperCase(); },
}));
app.post("/items/:id", json({ limit: 512 }), (req, res) => {
  const id: string = req.params.id;
  req.signal.throwIfAborted();
  res.status(201).json({ id, data: req.body, page: req.query.get("page") });
});
const serve = await createStaticHandler("./public", {
  maxFileBytes: 1024,
  immutable: (path, digest) => path === "/assets/" + digest + ".js",
});
await serve.refresh();
app.use(serve);
app.use("/assets", serve);
Router().use("/files", serve);
app.get("/files/*path", (req, res) => res.text(req.params.path.toUpperCase()));
app.get("/*", (req, res) => res.text(req.params["*"].toUpperCase()));
app.notFound((_, res) => res.empty());
app.onError((error, req, res, next) => {
  if (error instanceof Error) return res.text("Request failed");
  return next(error);
});
const server = await app.listen(({ port }) => { port.toFixed(); });
await server.close();

createServer({ port: "8080" });
await app.listen(process.env.PORT || 3000, ({ port }) => { port.toFixed(); });
await app.close();
// @ts-expect-error A boolean is not a port.
createServer({ port: true });
// @ts-expect-error TLS requires a matching private key path.
createServer({ tls: { certFile: "certificate.pem" } });
createServer({ onEvent(event) {
  if (event.type === "response") event.durationMs.toFixed(2);
  // @ts-expect-error No request payload is exposed to the sink.
  event.body;
} });
app.get("/users/:id/files/:name", (req, res) => {
  const id: string = req.params.id;
  const name: string = req.params.name;
  // @ts-expect-error Missing parameters require a check.
  const other: string = req.params.other;
  // @ts-expect-error Runtime parameters are frozen.
  req.params.name = "changed";
  res.json({ id, name });
});
// @ts-expect-error A route requires a handler.
app.get("/missing");
app.get("/", (req, res) => {
  // @ts-expect-error The middleware must validate untrusted input first.
  req.body.name;
  // @ts-expect-error 200 is not a redirect status.
  res.redirect("/", 200);
  // @ts-expect-error Stream chunks must be strings or byte arrays.
  res.stream((async function* () { yield 123; })());
  // @ts-expect-error The byte length must be numeric.
  res.stream(chunks(), { length: "3" });
});

const api = Router();
api.get("/users/:id", (req, res) => { req.params.id.toUpperCase(); res.json({}); });
api.use(trace).use("/nested", Router().post("/x", (_, res) => res.empty()));
app.use("/api", api).use(Router());
// @ts-expect-error Mount paths need a router.
app.use("/api", trace);
