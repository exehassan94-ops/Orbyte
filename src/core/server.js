import { logHandlerFailure } from "../http/failure.js";
import { listenHttp } from "../http/http-server.js";
import { beginErrorResponse } from "../http/reply.js";
import { resolveConfig } from "./config.js";
import { METHODS, Router } from "../router/router.js";
import { compileRouter, isRouter, mountTarget } from "../router/modular-router.js";
import { runMiddleware, validateMiddleware } from "../middleware/middleware-engine.js";

export function createServer(options = {}) {
  const router = new Router();
  const globalStack = [];
  const errorStack = [];
  const pages = new Map();
  const config = resolveConfig(options);
  let listener;

  async function dispatch(request, reply) {
    const route = router.resolve(request.method, request.path);
    request.params = route.params ?? Object.create(null);
    request.route = route.path;
    request.allowedMethods = () => router.allowedMethods(request.path);
    function page(status, headers) {
      const render = pages.get(status);
      if (!render) return reply.empty({ status, headers });
      reply.status(status);
      for (const [name, value] of Object.entries(headers ?? {})) reply.setHeader(name, value);
      return render(request, reply);
    }
    const endpoint = route.handler ?? (() => page(route.status, route.headers));
    try {
      await runMiddleware([...globalStack, endpoint], request, reply);
      if (!reply.prepared) throw new Error("Missing response");
    } catch (error) {
      if (reply.prepared) throw error;
      const handlers = [...errorStack];
      if (pages.has(500)) {
        handlers.push((cause) => {
          logHandlerFailure(config.logger ?? console, cause);
          return page(500);
        });
      }
      if (!handlers.length) throw error;
      reply[beginErrorResponse]();
      await runMiddleware(handlers, request, reply, error);
    }
  }

  const app = {
    errorPage(status, render) {
      if (!Number.isInteger(status) || status < 400 || status > 599) {
        throw new RangeError("Expected a 4xx or 5xx status");
      }
      validateMiddleware([render]);
      if (pages.has(status)) throw new Error("Duplicate error page");
      pages.set(status, render);
      return app;
    },

    notFound(render) {
      return app.errorPage(404, render);
    },

    onError(...handlers) {
      validateMiddleware(handlers);
      errorStack.push(...handlers);
      return app;
    },

    use(...handlers) {
      const mount = typeof handlers[0] === "string" ? 1 : 0;
      if (mount || isRouter(handlers[0])) {
        const target = mountTarget(handlers);
        if (handlers.length !== mount + 1 || !isRouter(target)) {
          throw new TypeError("Expected a router or a prefixed static handler");
        }
        for (const { method, path, handlers: stack } of compileRouter(target, mount ? handlers[0] : "/")) {
          router.register(method, path, (req, res) => runMiddleware(stack, req, res));
        }
        return app;
      }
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
