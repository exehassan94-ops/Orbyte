const decoder = new TextDecoder("utf-8", { fatal: true });

export function json({ limit = 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new RangeError("Invalid JSON limit");

  return function parseJson(req, res, next) {
    const types = req.headers.get("content-type");
    if (!types || !Buffer.isBuffer(req.body)) return next();
    if (types.length !== 1) return res.empty({ status: 400 });
    const [type, ...params] = types[0]
      .split(";")
      .map((part) => part.trim().toLowerCase());
    if (
      type !== "application/json" &&
      !/^application\/[\w.+-]+\+json$/.test(type)
    )
      return next();
    if (req.body.length > limit) return res.empty({ status: 413 });
    const encoding = req.headers
      .get("content-encoding")
      ?.join(",")
      .toLowerCase();
    if (
      (encoding && encoding !== "identity") ||
      params.some(
        (part) =>
          /^charset\s*=/.test(part) &&
          !/^charset\s*=\s*(utf-8|"utf-8")$/.test(part),
      )
    ) {
      return res.empty({ status: 415 });
    }
    req.rawBody = req.body;
    if (req.rawBody.length === 0) {
      req.body = undefined;
      return next();
    }
    try {
      req.body = JSON.parse(decoder.decode(req.rawBody));
    } catch {
      return res.empty({ status: 400 });
    }
    return next();
  };
}
