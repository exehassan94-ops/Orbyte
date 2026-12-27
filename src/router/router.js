import { REST, compilePath, parameters, specificity } from "./params.js";

export const METHODS = Object.freeze(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function allowedMethods(methods) {
  return METHODS.filter((method) =>
    methods.has(method) || method === "OPTIONS" || (method === "HEAD" && methods.has("GET"))
  ).join(", ");
}
// Match the encoded path syntax accepted by the request-line parser, excluding queries.
export const PATH = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@/-]|%[0-9A-Fa-f]{2})*$/;

function canonical(path) {
  return path.replace(/%[a-fA-F0-9]{2}/g, escape => escape.toUpperCase());
}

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

    const key = canonical(path);
    const { parts, names } = compilePath(key);
    if (names.length) {
      // Fixed-length matches run first. Bucket zero holds trailing wildcards.
      const bucket = parts.at(-1) === REST ? 0 : parts.length;
      const patterns = this.#patterns.get(bucket) ?? [];
      let pattern = patterns.find((item) => parts.every((part, i) => part === item.parts[i]));
      if (!pattern) {
        pattern = { parts, methods: new Map() };
        patterns.push(pattern);
        patterns.sort(specificity);
        this.#patterns.set(bucket, patterns);
      }
      if (pattern.methods.has(method)) throw new Error("Duplicate route: " + method + " " + path);
      pattern.methods.set(method, { path, handler, names });
      this.#registered.add(method);
      return this;
    }

    let methods = this.#routes.get(key);
    if (!methods) {
      methods = new Map();
      this.#routes.set(key, methods);
    }
    if (methods.has(method)) throw new Error("Duplicate route: " + method + " " + path);
    methods.set(method, Object.freeze({ method, path, handler }));
    this.#registered.add(method);
    return this;
  }

  *#matches(path) {
    if (typeof path !== "string" || !PATH.test(path)) return;
    path = canonical(path);
    const methods = this.#routes.get(path);
    if (methods) yield { methods };
    if (!this.#patterns.size) return;
    const parts = path.split("/");
    for (const bucket of [parts.length, 0]) {
      for (const pattern of this.#patterns.get(bucket) ?? []) {
        if (pattern.parts.length > parts.length) continue;
        const values = [];
        const matches = pattern.parts.every((part, i) => {
          if (part === REST) {
            values.push(parts.slice(i).join("/"));
            return true;
          }
          if (part !== null) return part === parts[i];
          if (!parts[i]) return false;
          values.push(parts[i]);
          return true;
        });
        if (matches) yield { methods: pattern.methods, values };
      }
    }
  }

  #select(method, match) {
    const route = match?.methods.get(method);
    if (!route) return null;
    if (!match.values) return route;
    const { path, handler, names } = route;
    return Object.freeze({ method, path, handler, params: parameters(names, match.values) });
  }

  match(method, path) {
    for (const match of this.#matches(path)) {
      if (match.methods.has(method)) return this.#select(method, match);
    }
    return null;
  }

  allowedMethods(path) {
    if (path === null) return allowedMethods(this.#registered).split(", ");
    const methods = new Set();
    for (const match of this.#matches(path)) {
      for (const method of match.methods.keys()) methods.add(method);
    }
    return methods.size ? allowedMethods(methods).split(", ") : [];
  }

  // Return a handler match or an automatic empty HTTP response.
  resolve(method, path) {
    if (!METHODS.includes(method)) return { status: 501 };
    // RequestLineParser represents the server-wide OPTIONS * target as null.
    if (method === "OPTIONS" && path === null) {
      return { status: 204, headers: { Allow: allowedMethods(this.#registered) } };
    }
    try {
      const route = this.match(method, path) ?? (method === "HEAD" && this.match("GET", path));
      if (route) return route;
    } catch (error) {
      if (error instanceof URIError) return { status: 400 };
      throw error;
    }
    const allowed = this.allowedMethods(path);
    if (!allowed.length) return { status: 404 };
    return {
      status: method === "OPTIONS" ? 204 : 405,
      headers: { Allow: allowed.join(", ") },
    };
  }
}
