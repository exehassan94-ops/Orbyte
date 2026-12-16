import { compilePath, parameters, specificity } from "./params.js";

export const METHODS = Object.freeze(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function allowedMethods(methods) {
  return METHODS.filter((method) =>
    methods.has(method) || method === "OPTIONS" || (method === "HEAD" && methods.has("GET"))
  ).join(", ");
}
// Match the encoded path syntax accepted by the request-line parser, excluding queries.
const PATH = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@/-]|%[0-9A-Fa-f]{2})*$/;

export class Router {
  #routes = new Map();
  #patterns = new Map();
  #registered = new Set();

  register(method, path, handler) {
    if (!METHODS.includes(method)) throw new TypeError("Unsupported route method");
    if (typeof path !== "string" || !PATH.test(path)) {
      throw new TypeError("Expected an encoded route path starting with / and no query or fragment");
    }
    if (typeof handler !== "function") throw new TypeError("Expected a route handler");

    const { parts, names } = compilePath(path);
    if (names.length) {
      const patterns = this.#patterns.get(parts.length) ?? [];
      let pattern = patterns.find((item) => parts.every((part, i) => part === item.parts[i]));
      if (!pattern) {
        pattern = { parts, methods: new Map() };
        patterns.push(pattern);
        patterns.sort(specificity);
        this.#patterns.set(parts.length, patterns);
      }
      if (pattern.methods.has(method)) throw new Error("Duplicate route: " + method + " " + path);
      pattern.methods.set(method, { path, handler, names });
      this.#registered.add(method);
      return this;
    }

    let methods = this.#routes.get(path);
    if (!methods) {
      methods = new Map();
      this.#routes.set(path, methods);
    }
    if (methods.has(method)) throw new Error("Duplicate route: " + method + " " + path);
    methods.set(method, Object.freeze({ method, path, handler }));
    this.#registered.add(method);
    return this;
  }

  #lookup(path) {
    const methods = this.#routes.get(path);
    if (methods) return { methods };
    if (typeof path !== "string" || !PATH.test(path)) return null;
    const parts = path.split("/");
    for (const pattern of this.#patterns.get(parts.length) ?? []) {
      const values = [];
      const matches = pattern.parts.every((part, i) => {
        if (part !== null) return part === parts[i];
        if (!parts[i]) return false;
        values.push(parts[i]);
        return true;
      });
      if (matches) return { methods: pattern.methods, values };
    }
    return null;
  }

  #select(method, match) {
    const route = match?.methods.get(method);
    if (!route) return null;
    if (!match.values) return route;
    const { path, handler, names } = route;
    return Object.freeze({ method, path, handler, params: parameters(names, match.values) });
  }

  match(method, path) {
    return this.#select(method, this.#lookup(path));
  }

  allowedMethods(path) {
    const methods = path === null ? this.#registered : this.#lookup(path)?.methods;
    return methods ? allowedMethods(methods).split(", ") : [];
  }

  // Return a handler match or an automatic empty HTTP response.
  resolve(method, path) {
    if (!METHODS.includes(method)) return { status: 501 };
    // RequestLineParser represents the server-wide OPTIONS * target as null.
    if (method === "OPTIONS" && path === null) {
      return { status: 204, headers: { Allow: allowedMethods(this.#registered) } };
    }
    const match = this.#lookup(path);
    if (!match) return { status: 404 };
    const selected = method === "HEAD" && !match.methods.has("HEAD") ? "GET" : method;
    if (match.methods.has(selected)) {
      try {
        return this.#select(selected, match);
      } catch (error) {
        if (error instanceof URIError) return { status: 400 };
        throw error;
      }
    }
    return {
      status: method === "OPTIONS" ? 204 : 405,
      headers: { Allow: allowedMethods(match.methods) },
    };
  }
}
