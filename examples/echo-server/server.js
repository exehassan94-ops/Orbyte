import { listenTcp } from "../../src/transport/tcp-server.js";

const [host = "127.0.0.1", port = "8080"] = process.argv.slice(2);

try {
  const server = await listenTcp({
    host,
    port: Number(port),
    onConnection(socket) {
      socket.on("data", (chunk) => console.info(`[Orbyte] Received ${chunk.length} bytes`));
      // Piping respects write backpressure and ends the reply on EOF.
      socket.pipe(socket);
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
} catch (error) {
  console.error("[Orbyte] Startup failed", error.message);
  process.exitCode = 1;
}
