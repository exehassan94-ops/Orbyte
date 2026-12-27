import { handlerFailure, protocolFailure } from "./failure.js";
import { listenTcp } from "../transport/tcp-server.js";
import { readRequests } from "./request-listener.js";
import { RequestParseError } from "./parser/request-parser.js";
import { streamFile } from "../static/file-stream.js";
import { createLifecycle } from "./connection-lifecycle.js";
import { upload } from "./upload.js";
import { resolveConfig } from "../core/config.js";
import { createReporter } from "../core/events.js";
import { respond } from "./reply.js";
import { writeStream } from "./response-stream.js";
import { write } from "../transport/write.js";

export async function listenHttp(options = {}) {
  const { onRequest, ...settings } = options;
  const {
    limits, logger = console, idleTimeoutMs, requestTimeoutMs, headerTimeoutMs, bodyTimeoutMs, onEvent,
    handlerTimeoutMs, writeTimeoutMs, maxRequestsPerConnection, streamBodies, ...transport
  } = resolveConfig(settings);
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");
  const report = createReporter(onEvent);
  const lifecycle = createLifecycle({ idleTimeoutMs, requestTimeoutMs, headerTimeoutMs, bodyTimeoutMs, report });
  const pending = new Set();
  const server = await listenTcp({
    ...transport,
    report,
    logger,
    allowHalfOpen: true,
    onConnection(socket) {
      const task = serve(socket);
      pending.add(task);
      return task.finally(() => pending.delete(task));
    },
  });

  async function serve(socket) {
    const connection = lifecycle.track(socket);
    const send = (bytes) => write(socket, bytes, writeTimeoutMs, report);
    let served = 0;
    try {
      for await (const request of readRequests(socket, limits, connection, send, streamBodies)) {
        const started = report && performance.now();
        report?.({ type: "request" });
        if (++served === maxRequestsPerConnection) request.close = true;
        const legacy = request.version === "1.0";
        const controller = new AbortController();
        let response;
        try {
          response = await respond(onRequest, request, socket, handlerTimeoutMs, controller);
        } catch (error) {
          if (connection.expired) return;
          const framing = request[upload]?.error;
          response = framing ? protocolFailure(framing.code) : handlerFailure(logger, error);
          if (framing) report?.({ type: "parse-error", status: response.status });
          else if (response.status === 503) report?.({ type: "timeout", phase: "handler" });
        }
        try {
          if (connection.expired) {
            controller.abort(new Error("Connection closed before response"));
            return;
          }
          const active = request[upload];
          active?.stream.destroy();
          connection.writing();
          if (legacy) response.wire.write("HTTP/1.0", 0, "ascii");
          // Shutdown can begin after the handler has prepared the response.
          if ((connection.draining || (active && !active.complete)) && !response.close) {
            response.close = true;
            const split = response.wire.indexOf("\r\n\r\n") + 2;
            await send(response.wire.subarray(0, split));
            await send(Buffer.from("Connection: close\r\n"));
            await send(response.wire.subarray(split));
          } else {
            await send(response.wire);
          }
          if (response.file && response.length) {
            await streamFile(response.file, response.length, send, response.offset);
          }
          if (response.stream && !response.headOnly) {
            await writeStream(response, send, socket, controller, writeTimeoutMs, report);
          }
          report?.({ type: "response", status: response.status, durationMs: performance.now() - started });
        } catch (error) {
          controller.abort(error);
          // After headers, a failed producer must never trigger another HTTP reply.
          if (response.stream) socket.destroy();
          throw error;
        } finally {
          response.stream?.dispose();
          await response.file?.close();
        }
        if (response.close) break;
      }
    } catch (error) {
      if (!(error instanceof RequestParseError) || socket.destroyed) throw error;
      connection.writing();
      const failure = protocolFailure(error.code);
      report?.({ type: "parse-error", status: failure.status });
      await send(failure.wire);
    } finally {
      connection.closing();
    }
    // Flush the final response even when the client already sent FIN.
    if (!socket.destroyed) socket.destroySoon();
  }

  const close = server.close;
  let shutdown;
  server.close = () => {
    lifecycle.drain();
    // Socket close can precede async file cleanup on the forced-close path.
    shutdown ??= close().then(async () => {
      await Promise.allSettled(pending);
    });
    return shutdown;
  };
  return server;
}
