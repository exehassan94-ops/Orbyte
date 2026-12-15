import { listenHttp } from "../http/http-server.js";
import { METHODS, Router } from "../router/router.js";

export function createServer(options = {}) {
  const router = new Router();
  const config = { ...options };
  let listener;

  function dispatch(request, reply) {
    const route = router.resolve(request.method, request.path);
    if (!route.handler) return reply.empty(route);
    request.params = route.params ?? Object.create(null);
    return route.handler(request, reply);
  }

  const app = {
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
    app[method.toLowerCase()] = (path, handler) => {
      router.register(method, path, handler);
      return app;
    };
  }
  return app;
}
