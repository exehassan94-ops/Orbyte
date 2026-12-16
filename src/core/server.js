import { listenHttp } from "../http/http-server.js";
import { METHODS, Router } from "../router/router.js";
import { runMiddleware, validateMiddleware } from "../middleware/middleware-engine.js";

export function createServer(options = {}) {
  const router = new Router();
  const globalStack = [];
  const errorStack = [];
  const config = { ...options };
  let listener;

  async function dispatch(request, reply) {
    const route = router.resolve(request.method, request.path);
    request.params = route.params ?? Object.create(null);
    request.route = route.path;
    request.allowedMethods = () => router.allowedMethods(request.path);
    const endpoint = route.handler ?? (() => reply.empty(route));
    try {
      await runMiddleware([...globalStack, endpoint], request, reply);
      if (!reply.prepared) throw new Error("Missing response");
    } catch (error) {
      if (reply.prepared || !errorStack.length) throw error;
      reply.status(500);
      await runMiddleware([...errorStack], request, reply, error);
    }
  }

  const app = {
    onError(...handlers) {
      validateMiddleware(handlers);
      errorStack.push(...handlers);
      return app;
    },

    use(...handlers) {
      validateMiddleware(handlers);
      globalStack.push(...handlers);
      return app;
    },

    async listen(port = config.port, callback) {
      if (typeof port === "function" && callback === undefined) {
        callback = port;
        port = config.port;
      }
      if (callback !== undefined && typeof callback !== "function") {
        throw new TypeError("Expected a listening callback");
      }
      if (listener) throw new Error("Server already started");
      const current = listenHttp({ ...config, port, onRequest: dispatch });
      listener = current;
      try {
        const server = await current;
        await callback?.(server.address);
        return {
          address: server.address,
          get activeConnections() { return server.activeConnections; },
          close: () => listener === current ? app.close() : server.close(),
        };
      } catch (error) {
        if (listener === current) await app.close();
        throw error;
      }
    },

    async close() {
      const current = listener;
      if (!current) return;
      try {
        const server = await current.catch(() => null);
        await server?.close();
      } finally {
        if (listener === current) listener = undefined;
      }
    },
  };

  for (const method of METHODS) {
    app[method.toLowerCase()] = (path, ...handlers) => {
      validateMiddleware(handlers);
      router.register(method, path, (req, res) => runMiddleware(handlers, req, res));
      return app;
    };
  }
  return app;
}
