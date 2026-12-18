export function logger({ write = console.info } = {}) {
  if (typeof write !== "function")
    throw new TypeError("Expected a log function");
  return async function logRequest(req, res, next) {
    // Log only registered patterns. Actual paths can contain sensitive values.
    await write({ method: req.method, route: req.route ?? null });
    return next();
  };
}
