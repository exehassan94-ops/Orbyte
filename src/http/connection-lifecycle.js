import { empty } from "./response.js";

export function createLifecycle({ idleTimeoutMs, requestTimeoutMs }) {
  const idleSockets = new Set();
  let draining = false;
  return {
    drain() {
      draining = true;
      for (const socket of idleSockets) socket.destroy();
    },
    track(socket) {
      let timer;
      let receiving = false;
      let expired = false;

      function clear() {
        clearTimeout(timer);
        idleSockets.delete(socket);
        receiving = false;
      }
      function expire() {
        if (socket.destroyed) return;
        expired = true;
        if (receiving) {
          socket.end(empty({ status: 408, close: true }));
          socket.destroySoon();
        } else {
          socket.destroy();
        }
      }
      socket.once("close", clear);
      return {
        get expired() { return expired; },
        get draining() { return draining; },
        idle() {
          clear();
          if (draining) return socket.destroy();
          idleSockets.add(socket);
          if (idleTimeoutMs) timer = setTimeout(expire, idleTimeoutMs);
        },
        receiving() {
          // Further fragments must not restart the request deadline.
          if (receiving) return;
          clear();
          receiving = true;
          if (requestTimeoutMs) timer = setTimeout(expire, requestTimeoutMs);
        },
        processing: clear,
        clear,
      };
    },
  };
}
