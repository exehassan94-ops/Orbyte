import { listenTcp } from "../transport/tcp-server.js";
import { RequestParser } from "./parser/request-parser.js";

// Phase 3 receives requests only. Response serialization belongs to Phase 4.
export async function listenRequests({ onRequest, limits, ...transport } = {}) {
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");

  return listenTcp({
    ...transport,
    async onConnection(socket) {
      const parser = new RequestParser(limits);
      // Let the transport handle failures and close the affected socket.
      for await (const input of socket.iterator({ destroyOnReturn: false })) {
        let bytes = input;
        while (bytes.length) {
          const result = parser.push(bytes);
          if (!result) break;
          const close = result.request.close;
          await onRequest(result.request);
          if (socket.destroyed) return;
          if (close) {
            socket.destroy();
            return;
          }
          bytes = result.remainder;
        }
      }
      parser.end();
    },
  });
}
