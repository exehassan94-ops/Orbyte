import { createConnection } from "node:net";
import { buffer } from "node:stream/consumers";
import { createServer } from "orbyte-server";

export async function listen(t, configure, options = {}) {
  const app = createServer({ port: 0, logger: { info() {}, error() {} }, ...options });
  configure(app);
  const { address } = await app.listen();
  t.after(() => app.close());
  function connect() {
    const socket = createConnection({ host: address.address, port: address.port });
    socket.setTimeout(5000, () => socket.destroy(new Error("TCP exchange timed out")));
    t.after(() => socket.destroy());
    return socket;
  }
  async function exchange(message, fin = false) {
    const socket = connect();
    if (fin) socket.end(message);
    else socket.write(message);
    return (await buffer(socket)).toString();
  }
  return { connect, exchange };
}

export function message(line, headers = "", body = "") {
  return line + " HTTP/1.1\r\nHost: local\r\nConnection: close\r\n" + headers + "\r\n" + body;
}
