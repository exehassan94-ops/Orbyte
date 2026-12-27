import { log } from "./log.js";
import { once } from "node:events";
import { createServer } from "node:net";
import { createTlsServer } from "../security/tls-server.js";

export async function listenTcp({
  host = "127.0.0.1",
  port = 8080,
  maxConnections = 100,
  maxConnectionsPerIp = 0,
  shutdownTimeoutMs = 5000,
  logger = console,
  logConnections = false,
  allowHalfOpen = false,
  tls,
  report,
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

  if (!Number.isSafeInteger(maxConnectionsPerIp) || maxConnectionsPerIp < 0) {
    throw new RangeError("Invalid per-IP connection limit");
  }
  const counts = new Map();
  const sockets = new Set();
  function handleConnection(socket) {
    if (socket.destroyed) return;
    const peer = logConnections ? socket.remoteAddress + ":" + socket.remotePort : undefined;
    socket.on("error", () => {
      if (peer) log(logger, "error", "[Orbyte] Client error", peer, "SOCKET_ERROR");
      else log(logger, "error", "[Orbyte] Client error", "SOCKET_ERROR");
      socket.destroy();
    });
    if (peer) {
      socket.once("close", () => log(logger, "info", "[Orbyte] Disconnected", peer));
      log(logger, "info", "[Orbyte] Connected", peer);
    }
    try {
      Promise.resolve(onConnection(socket)).catch((error) => socket.destroy(error));
    } catch (error) {
      socket.destroy(error);
    }
  }
  const server = tls === undefined
    ? createServer({ allowHalfOpen }, handleConnection)
    : await createTlsServer(tls, allowHalfOpen, handleConnection);
  // Count the underlying TCP connection even before a TLS handshake completes.
  server.prependListener("connection", (socket) => {
    // Capture the TCP peer before close, never an application-supplied header.
    const ip = socket.remoteAddress;
    if (maxConnectionsPerIp) {
      const count = counts.get(ip) ?? 0;
      if (count >= maxConnectionsPerIp) return socket.destroy();
      counts.set(ip, count + 1);
    }
    sockets.add(socket);
    socket.once("close", hadError => {
      sockets.delete(socket);
      if (maxConnectionsPerIp) {
        const remaining = counts.get(ip) - 1;
        if (remaining) counts.set(ip, remaining);
        else counts.delete(ip);
      }
      report?.({ type: "disconnected", active: sockets.size, hadError });
    });
    report?.({ type: "connected", active: sockets.size });
  });
  if (tls && report) server.on("tlsClientError", () => report({ type: "tls-error" }));
  server.maxConnections = maxConnections;
  server.listen({ host, port });
  await once(server, "listening");
  server.on("error", () => log(logger, "error", "[Orbyte] Server error", "LISTENER_ERROR"));
  const address = server.address();
  log(logger, "info", `[Orbyte] Listening on ${address.address}:${address.port}`);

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
          if (error) {
            log(logger, "error", "[Orbyte] Shutdown failed", "SHUTDOWN_FAILED");
            reject(error);
          }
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
