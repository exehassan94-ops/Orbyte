import { log } from "../transport/log.js";
import { listenTcp } from "../transport/tcp-server.js";
import { RequestParser, RequestParseError } from "./parser/request-parser.js";
import { createUpload } from "./upload.js";

// Yield only one message at a time so the consumer controls pipelining.
export async function* readRequests(socket, limits, lifecycle, send = bytes => socket.write(bytes), streamBodies = false) {
  const parser = new RequestParser(limits);
  const source = socket.iterator({ destroyOnReturn: false });
  const uploads = streamBodies && createUpload(parser, source, lifecycle, send);
  lifecycle?.idle();
  for await (const input of source) {
    let bytes = input;
    while (bytes.length) {
      if (lifecycle?.expired) return;
      lifecycle?.receiving();
      const result = parser.push(bytes, uploads?.emit);
      if (parser.readingBody) lifecycle?.body();
      if (!result && parser.needsContinue) await send(Buffer.from("HTTP/1.1 100 Continue\r\n\r\n"));
      if (!result) break;
      const active = result.streaming && uploads.attach(result);
      if (!active) lifecycle?.processing();
      const close = result.request.close;
      try {
        yield result.request;
      } finally {
        if (active) {
          active.stream.destroy();
          // Wake a pending iterator read if a handler ended mid-upload.
          if (!active.complete && !socket.destroyed) socket.destroySoon();
        }
      }
      if (socket.destroyed || close || lifecycle?.draining) return;
      bytes = result.remainder;
      if (!bytes.length) lifecycle?.idle();
    }
  }
  if (!lifecycle?.expired) parser.end();
}

export async function listenRequests({ onRequest, limits, logger = console, ...transport } = {}) {
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");

  return listenTcp({
    ...transport,
    logger,
    async onConnection(socket) {
      try {
        for await (const request of readRequests(socket, limits)) {
          const close = request.close;
          await onRequest(request);
          if (close) socket.destroy();
        }
      } catch (error) {
        if (!(error instanceof RequestParseError)) throw error;
        log(logger, "error", "[Orbyte] Invalid request", error.code);
        socket.destroy();
      }
    },
  });
}
