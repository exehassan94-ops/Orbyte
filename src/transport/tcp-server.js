import { once } from "node:events";
import { createServer } from "node:net";

export async function listenTcp({
  host = "127.0.0.1",
  port = 8080,
  maxConnections = 100,
  shutdownTimeoutMs = 5000,
  logger = console,
  allowHalfOpen = false,
  onConnection,
} = {}) {
  if (typeof onConnection !== "function") {
    throw new TypeError("A connection handler is required");
  }
  if (typeof host !== "string" || !host.trim()) {
    throw new TypeError("Expected a nonempty host");
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError("Expected a port from 0 to 65535");
  }
  if (!Number.isSafeInteger(maxConnections) || maxConnections < 1) {
    throw new RangeError("Expected a positive connection limit");
  }
  if (!Number.isInteger(shutdownTimeoutMs) || shutdownTimeoutMs < 0 ||
      shutdownTimeoutMs > 2 ** 31 - 1) {
    throw new RangeError("Invalid shutdown timeout");
  }

  const sockets = new Set();
  const server = createServer({ allowHalfOpen }, (socket) => {
    const peer = `${socket.remoteAddress}:${socket.remotePort}`;
    sockets.add(socket);
    socket.on("error", (error) => {
      logger.error("[Orbyte] Client error", peer, error.message);
      socket.destroy();
    });
    socket.once("close", () => {
      sockets.delete(socket);
      logger.info("[Orbyte] Disconnected", peer);
    });
    logger.info("[Orbyte] Connected", peer);
    try {
      Promise.resolve(onConnection(socket)).catch((error) => socket.destroy(error));
    } catch (error) {
      socket.destroy(error);
    }
  });
  server.maxConnections = maxConnections;
  server.listen({ host, port });
  await once(server, "listening");
  server.on("error", (error) => logger.error("[Orbyte] Server error", error.message));
  const address = server.address();
  logger.info(`[Orbyte] Listening on ${address.address}:${address.port}`);

  let shutdown;
  return {
    address,
    get activeConnections() {
      return sockets.size;
    },
    close() {
      shutdown ??= new Promise((resolve, reject) => {
        // Stop accepting clients immediately, then let existing streams finish.
        const deadline = setTimeout(() => {
          for (const socket of sockets) socket.destroy();
        }, shutdownTimeoutMs);
        server.close((error) => {
          clearTimeout(deadline);
          if (error) reject(error);
          // Node can close the listener before the final socket close event.
          else resolve(Promise.all(Array.from(sockets, (socket) =>
            new Promise((done) => socket.once("close", done))
          )).then(() => undefined));
        });
      });
      return shutdown;
    },
  };
}
