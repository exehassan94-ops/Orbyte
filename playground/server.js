import { fileURLToPath } from "node:url";
import { createServer } from "../src/index.js";
import { createStaticHandler } from "../src/static/static-server.js";
import { websiteConfig } from "./listener.js";

// Render builds the site before startup. Local previews rebuild on each launch.
const { buildOnStart, host, port } = websiteConfig(process.env, process.argv[2]);
if (buildOnStart) await import("./build.js");

const root = fileURLToPath(new URL("./dist/", import.meta.url));
const serve = await createStaticHandler(root);
const app = createServer({ host, port });
app.use((req, res) => {
  res.setHeader("Content-Security-Policy",
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  return serve(req, res);
});
await app.listen();
process.once("SIGINT", () => app.close());
process.once("SIGTERM", () => app.close());
