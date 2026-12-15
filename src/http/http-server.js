import { listenTcp } from "../transport/tcp-server.js";
import { readRequests } from "./request-listener.js";
import { RequestParseError } from "./parser/request-parser.js";
import { binary, empty, html, json, text } from "./response.js";

function errorStatus(code) {
  switch (code) {
    case "BODY_TOO_LARGE": return 413;
    case "LINE_TOO_LONG": return 414;
    case "HEADERS_TOO_LARGE":
    case "TOO_MANY_FIELDS": return 431;
    case "UNSUPPORTED_TRANSFER_ENCODING": return 501;
    case "UNSUPPORTED_VERSION": return 505;
    default: return 400;
  }
}

// Bind method and connection policy before application code sees the request.
async function respond(handler, request) {
  const { method, close } = request;
  let response;
  function prepare(format, args, options = {}) {
    if (response) throw new Error("Only one response is allowed");
    const settings = { ...options, method };
    if (settings.status < 200) throw new RangeError("Expected a final status");
    if (close) settings.close = true;
    const wire = format(...args, settings);
    response = { wire, close: settings.close };
  }

  const reply = {
    text: (value, options) => prepare(text, [value], options),
    html: (value, options) => prepare(html, [value], options),
    json: (value, options) => prepare(json, [value], options),
    binary: (bytes, type, options) => prepare(binary, [bytes, type], options),
    empty: (options) => prepare(empty, [], options),
  };
  await handler(request, reply);
  if (!response) throw new Error("Missing response");
  return response;
}

// Waiting for the write callback bounds outstanding writes to one per socket.
function write(socket, wire) {
  return new Promise((resolve, reject) => {
    socket.write(wire, (error) => error ? reject(error) : resolve());
  });
}

export async function listenHttp({ onRequest, limits, logger = console, ...transport } = {}) {
  if (typeof onRequest !== "function") throw new TypeError("A request handler is required");
  return listenTcp({
    ...transport,
    logger,
    allowHalfOpen: true,
    async onConnection(socket) {
      try {
        for await (const request of readRequests(socket, limits)) {
          let response;
          try {
            response = await respond(onRequest, request);
          } catch {
            logger.error("[Orbyte] Request handler failed");
            response = { wire: empty({ status: 500, close: true }), close: true };
          }
          if (socket.destroyed) return;
          await write(socket, response.wire);
          if (response.close) break;
        }
      } catch (error) {
        if (!(error instanceof RequestParseError) || socket.destroyed) throw error;
        await write(socket, empty({ status: errorStatus(error.code), close: true }));
      }
      // Flush the final response even when the client already sent FIN.
      if (!socket.destroyed) socket.destroySoon();
    },
  });
}
