import { listenTcp } from "../transport/tcp-server.js";
import { RequestParser } from "./parser/request-parser.js";

// Yield only one message at a time so the consumer controls pipelining.
export async function* readRequests(socket, limits) {
  const parser = new RequestParser(limits);
  for await (const input of socket.iterator({ destroyOnReturn: false })) {
    let bytes = input;
    while (bytes.length) {
      const result = parser.push(bytes);
      if (!result) break;
      const close = result.request.close;
      yield result.request;
      if (socket.destroyed || close) return;
      bytes = result.remainder;
    }
  }
  parser.end();
}

export async function listenRequests({ onRequest, limits, ...transport } = {}) {
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");

  return listenTcp({
    ...transport,
    async onConnection(socket) {
      for await (const request of readRequests(socket, limits)) {
        const close = request.close;
        await onRequest(request);
        if (close) socket.destroy();
      }
    },
  });
}
