import { mountedStatic } from "../static/static-server.js";
import { METHODS, PATH } from "./router.js";
import { validateMiddleware } from "../middleware/middleware-engine.js";

// Per-instance state lives here so the public object exposes only the documented API.
const internals = new WeakMap();

function normalizePrefix(prefix) {
  if (typeof prefix !== "string" || !PATH.test(prefix)) {
    throw new TypeError("Expected an encoded mount path starting with / and no query or fragment");
  }
  return prefix.replace(/\/+$/, "");
}

function join(prefix, path) {
  if (typeof path !== "string" || !PATH.test(path)) {
    throw new TypeError("Expected an encoded route path starting with / and no query or fragment");
  }
  return path === "/" && prefix ? prefix : prefix + path;
}

/**
 * Create an isolated group of routes and middleware. Mount it with
 * `app.use("/prefix", router)` or inside another router.
 */
export function Router() {
  const entries = [];
  const middleware = [];
  let mounted = false;

  function assertOpen() {
    if (mounted) throw new Error("Router is already mounted; register routes before mounting it");
  }

  // Copy this router's routes under a prefix. The first mount locks the router.
  function compile(prefix) {
    mounted = true;
    return entries.map(({ method, path, handlers }) => ({ method, path: join(prefix, path), handlers }));
  }

  const router = {
    use(...args) {
      assertOpen();
      const child = mountTarget(args);
      if (internals.has(child)) {
        if (args.length > (typeof args[0] === "string" ? 2 : 1)) {
          throw new TypeError("Expected a single router to mount");
        }
        const prefix = typeof args[0] === "string" ? normalizePrefix(args[0]) : "";
        if (child === router) throw new TypeError("A router cannot be mounted on itself");
        for (const route of internals.get(child).compile(prefix)) {
          entries.push({ ...route, handlers: [...middleware, ...route.handlers] });
        }
        return router;
      }
      if (typeof args[0] === "string") {
        throw new TypeError("Path-scoped middleware is not supported; mount a router instead");
      }
      validateMiddleware(args);
      middleware.push(...args);
      return router;
    },
  };

  for (const method of METHODS) {
    router[method.toLowerCase()] = (path, ...handlers) => {
      assertOpen();
      validateMiddleware(handlers);
      join("", path); // validate now so mistakes fail at the call site
      entries.push({ method, path, handlers: [...middleware, ...handlers] });
      return router;
    };
  }

  internals.set(router, { compile });
  return Object.freeze(router);
}

export function mountTarget(args) {
  if (typeof args[0] !== "string") return args[0];
  const serve = mountedStatic(args[1]);
  return serve ? Router().get("/*", serve) : args[1];
}

export function isRouter(value) {
  return internals.has(value);
}

/** Flatten a router into `{ method, path, handlers }` routes under a prefix. */
export function compileRouter(router, prefix = "/") {
  if (!internals.has(router)) throw new TypeError("Expected a Router");
  return internals.get(router).compile(normalizePrefix(prefix));
}
