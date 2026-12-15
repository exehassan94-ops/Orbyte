import { createConnection } from "node:net";

const [host = "127.0.0.1", port = "8080", message = "Hello Orbyte"] = process.argv.slice(2);
const expected = Buffer.from(message);

try {
  const socket = createConnection({ host, port: Number(port) });
  socket.setTimeout(5000, () => socket.destroy(new Error("Echo timed out")));
  socket.once("connect", () => socket.end(expected));
  let received = 0;
  for await (const chunk of socket) {
    if (!chunk.equals(expected.subarray(received, received + chunk.length))) {
      throw new Error("Unexpected echo data");
    }
    received += chunk.length;
  }
  if (received !== expected.length) throw new Error("Incomplete echo");
  console.log(`Verified ${received} bytes: ${message}`);
} catch (error) {
  console.error("[Orbyte] Client failed", error.message);
  process.exitCode = 1;
}
