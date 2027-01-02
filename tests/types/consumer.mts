import { Readable } from "node:stream";
import { Router, createServer, createStaticHandler, cors, json, logger, type CookieOptions, type Handler, type Response } from "orbyte-server";

const app = createServer({ port: 0, limits: { maxBodyBytes: 1024 } });
const options: CookieOptions = {
  secure: true, httpOnly: true, sameSite: "none", path: "/app", domain: "example.test",
  maxAge: 60_000, expires: new Date(),
};
app.get("/cookies/:name", (req, res) => {
  const name: string = req.params.name;
  const value: string | undefined = req.getCookie(name);
  const direct: string | undefined = req.cookies[name];
  const shadowed: string | undefined = req.cookies.toString;
  res.status(200).cookie(name, value ?? "").clearCookie("old", options)
    .cookie("theme", "light", options).clearCookie("stale").json({ direct, shadowed });

  // @ts-expect-error Missing cookies require a check.
  const missing: string = req.cookies.missing;
  // @ts-expect-error Lookup may return undefined.
  req.getCookie(name).toUpperCase();
  // @ts-expect-error Cookie names must be strings.
  req.getCookie(1);
  // @ts-expect-error The snapshot cannot be replaced.
  req.cookies = req.cookies;
  // @ts-expect-error The snapshot is frozen.
  req.cookies[name] = "changed";
  // @ts-expect-error Setting a cookie requires a value.
  res.cookie(name);
  // @ts-expect-error Values must be strings.
  res.cookie(name, 1);
  // @ts-expect-error Clearing requires a name.
  res.clearCookie();
  // @ts-expect-error Clearing takes options as the second argument.
  res.clearCookie(name, "value");
  // @ts-expect-error SameSite=None requires secure: true.
  res.cookie(name, "", { sameSite: "none" });
  // @ts-expect-error The same security requirement applies to deletion.
  res.clearCookie(name, { sameSite: "none", secure: false });
  // @ts-expect-error SameSite values are lowercase.
  res.cookie(name, "", { sameSite: "Strict" });
  // @ts-expect-error Lifetime is measured in milliseconds.
  res.cookie(name, "", { maxAge: "60000" });
  // @ts-expect-error Expiration requires a Date.
  res.cookie(name, "", { expires: Date.now() });
  // @ts-expect-error Unsupported attributes are rejected.
  res.clearCookie(name, { signed: true });
});

function chain<T extends Response>(res: T): T {
  return res.cookie("a", "", { sameSite: "strict" }).clearCookie("b", { sameSite: "lax" });
}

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
