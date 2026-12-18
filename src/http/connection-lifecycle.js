import { empty } from "./response.js";

const transitions = {
  connected: ["idle"],
  idle: ["headers"],
  headers: ["body", "processing", "writing"],
  body: ["processing", "writing"],
  processing: ["writing"],
  writing: ["idle", "headers"],
};

export function createLifecycle({ idleTimeoutMs, requestTimeoutMs, report }) {
  const idleSockets = new Set();
  let draining = false;
  return {
    drain() {
      draining = true;
      for (const socket of idleSockets) socket.destroy();
    },
    track(socket) {
      let state = "connected";
      let timer;

      function transition(next) {
        if (state === "closed" || state === next) return;
        if (next !== "closed" && next !== "closing") {
          if (state === "closing" || socket.destroyed) return;
          if (!transitions[state].includes(next)) {
            throw new Error("Invalid HTTP connection transition " + state + " to " + next);
          }
        }
        // Header and body reads share one absolute request deadline.
        if (next !== "body") {
          clearTimeout(timer);
          timer = undefined;
        }
        if (state === "idle") idleSockets.delete(socket);
        state = next;
        if (next === "idle") {
          if (draining) return socket.destroy();
          idleSockets.add(socket);
          if (idleTimeoutMs) timer = setTimeout(expire, idleTimeoutMs);
        } else if (next === "headers" && requestTimeoutMs) {
          timer = setTimeout(expire, requestTimeoutMs);
        }
      }

      function expire() {
        if (socket.destroyed) return;
        const reading = state === "headers" || state === "body";
        report?.({ type: "timeout", phase: state });
        transition("closing");
        if (!reading) return socket.destroy();
        socket.end(empty({ status: 408, close: true }));
        socket.destroySoon();
      }

      socket.once("close", () => transition("closed"));
      return {
        get state() { return state; },
        get expired() { return state === "closing" || state === "closed" || socket.destroyed; },
        get draining() { return draining; },
        idle() { transition("idle"); },
        receiving() { if (state !== "body") transition("headers"); },
        body() { transition("body"); },
        processing() { transition("processing"); },
        writing() { transition("writing"); },
        closing() { transition("closing"); },
      };
    },
  };
}
