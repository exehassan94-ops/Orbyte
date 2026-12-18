import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:tls";

export async function createTlsServer(options, allowHalfOpen, onConnection) {
  if (!options || typeof options !== "object" ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(options)) ||
      Object.keys(options).some(key => !["certFile", "keyFile", "handshakeTimeoutMs"].includes(key))) {
    throw new TypeError("Invalid or unsupported TLS options");
  }
  const { certFile, keyFile, handshakeTimeoutMs = 10000 } = options ?? {};
  if (![certFile, keyFile].every((path) => typeof path === "string" && path.trim())) {
    throw new TypeError("TLS requires certFile and keyFile paths");
  }
  if (!Number.isInteger(handshakeTimeoutMs) || handshakeTimeoutMs < 1 ||
      handshakeTimeoutMs > 2 ** 31 - 1) {
    throw new RangeError("Invalid TLS handshake timeout");
  }

  let cert, key;
  try {
    // A failed certificate read must not leave an unowned key read in flight.
    cert = await readFile(certFile);
    key = await readFile(keyFile);
  } catch {
    throw Object.assign(new Error("Cannot read TLS certificate or private key"), { code: "TLS_READ_FAILED" });
  }

  let server;
  try {
    const leaf = new X509Certificate(cert);
    const now = Date.now();
    if (now < Date.parse(leaf.validFrom) || now > Date.parse(leaf.validTo)) {
      throw new Error("Invalid certificate dates");
    }
    server = createServer({
      cert, key, allowHalfOpen,
      minVersion: "TLSv1.3",
      ALPNProtocols: ["http/1.1"],
      handshakeTimeout: handshakeTimeoutMs,
    }, onConnection);
  } catch {
    throw Object.assign(new Error("Invalid TLS certificate, validity period or private key"), { code: "TLS_INVALID" });
  } finally {
    key.fill(0);
  }
  server.on("tlsClientError", (_, socket) => socket.destroy());
  return server;
}
