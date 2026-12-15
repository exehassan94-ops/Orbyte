import { fileURLToPath } from "node:url";
import { listenHttp } from "../../src/http/http-server.js";
import { createStaticHandler } from "../../src/static/static-server.js";

const root = fileURLToPath(new URL("./public/", import.meta.url));
const server = await listenHttp({
  port: Number(process.argv[2] ?? 8080),
  onRequest: await createStaticHandler(root),
});

function stop() {
  server.close().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
