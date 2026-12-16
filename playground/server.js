import { fileURLToPath } from "node:url";
import { createServer } from "../src/index.js";
import "./build.js";
import { createStaticHandler } from "../src/static/static-server.js";

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const serve = await createStaticHandler(root);
const app = createServer({ port: Number(process.argv[2] ?? 3000) });
app.use((req, res) => {
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  return serve(req, res);
});
await app.listen();
process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
