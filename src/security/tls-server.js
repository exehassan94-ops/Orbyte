import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:tls";

export async function createTlsServer(options, allowHalfOpen, onConnection) {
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
    [cert, key] = await Promise.all([readFile(certFile), readFile(keyFile)]);
  } catch {
    throw new Error("Cannot read TLS certificate or private key");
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
    throw new Error("Invalid TLS certificate, validity period or private key");
  } finally {
    key.fill(0);
  }
  server.on("tlsClientError", (_, socket) => socket.destroy());
  return server;
}
