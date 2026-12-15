import { listenHttp } from "../../src/http/http-server.js";

const server = await listenHttp({
  port: Number(process.argv[2] ?? 8080),
  onRequest(request, reply) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.text("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    return reply.html("<!doctype html><html lang=\"en\"><title>Orbyte</title><h1>Welcome to Orbyte!</h1></html>");
  },
});

function stop() {
  server.close().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
