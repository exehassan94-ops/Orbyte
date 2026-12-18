const TOKEN = /^[!#$%&'*+.^_|\x60~0-9A-Za-z-]+$/;

export function cors({
  origins = "*",
  allowedHeaders = ["Content-Type"],
} = {}) {
  const anyOrigin = origins === "*";
  if (
    !anyOrigin &&
    (!Array.isArray(origins) ||
      origins.some((origin) => {
        if (typeof origin !== "string" || !/^https?:\/\//.test(origin))
          return true;
        return new URL(origin).origin !== origin;
      }))
  )
    throw new TypeError("Expected a list of exact HTTP origins or *");
  if (
    !Array.isArray(allowedHeaders) ||
    allowedHeaders.some((name) => typeof name !== "string" || !TOKEN.test(name))
  ) {
    throw new TypeError("Invalid CORS header list");
  }
  const trusted = new Set(origins);
  const allowed = new Set(allowedHeaders.map((name) => name.toLowerCase()));

  return function applyCors(req, res, next) {
    const origin = req.headers.get("origin");
    const requested = req.headers.get("access-control-request-method");
    const preflight = req.method === "OPTIONS" && requested !== undefined;
    res.setHeader("Vary", "Origin");
    if (!origin) return next();
    if (origin.length !== 1 || !origin[0]) return res.empty({ status: 400 });
    if (!anyOrigin && !trusted.has(origin[0])) {
      return preflight ? res.empty({ status: 403 }) : next();
    }
    if (preflight) {
      res.setHeader(
        "Vary",
        "Access-Control-Request-Method, Access-Control-Request-Headers",
      );
      const methods = req.allowedMethods();
      const names = (
        req.headers.get("access-control-request-headers") ?? []
      ).flatMap((line) =>
        line.split(",").map((name) => name.trim().toLowerCase()),
      );
      if (
        requested.length !== 1 ||
        !methods.includes(requested[0]) ||
        names.some((name) => !allowed.has(name))
      ) {
        return res.empty({ status: 403 });
      }
      res.setHeader("Access-Control-Allow-Methods", methods.join(", "));
      if (names.length)
        res.setHeader("Access-Control-Allow-Headers", names.join(", "));
    }
    res.setHeader("Access-Control-Allow-Origin", anyOrigin ? "*" : origin[0]);
    if (preflight) return res.empty({ status: 204 });
    return next();
  };
}
