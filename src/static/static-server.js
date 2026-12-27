import { openAsset, createAssetCheck, createPathResolver, StaticPathError } from "../security/path-validator.js";
import { mimeType } from "./mime-types.js";
import { bindSnapshot } from "./file-stream.js";

// Only handlers created here may be mounted with a path prefix.
const mounted = new WeakMap();

export function mountedStatic(handler) {
  return mounted.get(handler);
}

function validatorDate(dates) {
  if (dates?.length !== 1) return null;
  const date = new Date(dates[0]);
  return Number.isFinite(date.getTime()) && dates[0] === date.toUTCString() ? date : null;
}

function matchesTag(lines, tag, weak) {
  if (lines.length === 1 && lines[0] === "*") return true;
  // Commas inside quoted opaque tags are data, not list separators.
  for (const line of lines) {
    for (const [, item] of line.matchAll(/(?:^|,)[ \t]*((?:W\/)?"[^"]*")[ \t]*(?=,|$)/g)) {
      if (item === tag || (weak && item === "W/" + tag)) return true;
    }
  }
  return false;
}

// RFC 9110 §13.2.2 evaluates preconditions before cache hits and ranges.
function conditionalStatus(fields, tag, modified) {
  const match = fields.get("if-match");
  if (match) {
    if (!matchesTag(match, tag, false)) return 412;
  } else {
    const limit = validatorDate(fields.get("if-unmodified-since"));
    if (limit && modified > limit) return 412;
  }
  const exclude = fields.get("if-none-match");
  if (exclude) return matchesTag(exclude, tag, true) ? 304 : null;
  const since = validatorDate(fields.get("if-modified-since"));
  return since && modified <= since ? 304 : null;
}

// Ignore malformed or multipart requests. Only valid unsatisfiable ranges get 416.
function byteRange(request, size, tag, strongDate) {
  const values = request.headers.get("range");
  if (request.method !== "GET" || values?.length !== 1) return null;
  const condition = request.headers.get("if-range");
  // RFC 9110 §13.1.5 requires exact equality, unlike If-Unmodified-Since.
  if (condition && (condition.length !== 1 ||
      (condition[0] !== tag && condition[0] !== strongDate))) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(values[0]);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (match[1] && match[2] && end < start) return null;
  if (start >= size) return { unsatisfiable: true };
  return { start, end: Math.min(end, size - 1) };
}

async function sendAsset(path, matchesAsset, request, reply, { strongLastModified, immutable }) {
  const file = await openAsset(path);
  let transferred = false;
  try {
    // Validate the handle that will be streamed, even if the path changed during open.
    const info = await file.stat({ bigint: true });
    const asset = await matchesAsset(path, info, file);
    if (!asset) {
      return reply.empty({ status: 404 });
    }
    const modified = new Date(Number(info.mtimeMs));
    modified.setUTCMilliseconds(0);
    const headers = {
      "Accept-Ranges": "bytes",
      ETag: '"' + asset.hash + '"',
      "Last-Modified": modified.toUTCString(),
      "Cache-Control": "no-cache",
    };
    const status = conditionalStatus(request.headers, headers.ETag, modified);
    if (status !== 412 && immutable) {
      const digest = Buffer.from(asset.hash, "base64url").toString("hex");
      if (immutable(request.path, digest) === true) {
        headers["Cache-Control"] = "public, max-age=31536000, immutable";
      }
    }
    if (status) return reply.empty({ status, headers });
    const size = Number(info.size);
    const strongDate = strongLastModified && modified <= Date.now() ? headers["Last-Modified"] : null;
    const range = byteRange(request, size, headers.ETag, strongDate);
    if (range?.unsatisfiable) {
      return reply.empty({ status: 416, headers: { "Content-Range": "bytes */" + size } });
    }
    if (range) {
      reply.status(206);
      headers["Content-Range"] = "bytes " + range.start + "-" + range.end + "/" + size;
    }
    bindSnapshot(file, asset);
    reply.file(file, range ? range.end - range.start + 1 : size, {
      ...headers,
      "Content-Type": mimeType(path),
      "X-Content-Type-Options": "nosniff",
    }, range?.start);
    // The HTTP writer now owns this exact handle, including on HEAD and errors.
    transferred = true;
  } finally {
    if (!transferred) await file.close();
  }
}

export async function createStaticHandler(root, {
  maxFileBytes = 8 * 1024 * 1024,
  strongLastModified = false,
  immutable,
} = {}) {
  if (immutable !== undefined && typeof immutable !== "function") {
    throw new TypeError("Expected an immutable predicate");
  }
  const policy = { strongLastModified, immutable };
  if (typeof strongLastModified !== "boolean") {
    throw new TypeError("Expected a boolean for strongLastModified");
  }
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes < 0) {
    throw new RangeError("Invalid maxFileBytes");
  }
  const resolvePath = await createPathResolver(root);
  const base = await resolvePath("/");
  let matchesAsset = await createAssetCheck(base.path, maxFileBytes);

  function serveStatic(request, reply) {
    return servePath(request, reply, request.path);
  }

  async function servePath(request, reply, assetPath) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.empty({ status: 405, headers: { Allow: "GET, HEAD" } });
    }

    try {
      // Resolve the index through the same checks as an explicit file request.
      const path = assetPath.endsWith("/") ? assetPath + "index.html" : assetPath;
      const entry = await resolvePath(path);
      if (entry.kind !== "file") return reply.empty({ status: 404 });
      await sendAsset(entry.path, matchesAsset, request, reply, policy);
    } catch (error) {
      if (error instanceof StaticPathError && error.code !== "FILESYSTEM_ERROR") {
        return reply.empty({ status: error.code === "INVALID_PATH" ? 400 : 404 });
      }
      if (["ENOENT", "ENOTDIR", "EISDIR", "ELOOP", "EPERM", "EACCES"].includes(error.code)) {
        return reply.empty({ status: 404 });
      }
      throw error;
    }
  }

  // Only an explicit trusted refresh may admit new file identities.
  // A failed scan leaves the current inventory intact.
  serveStatic.refresh = async () => {
    matchesAsset = await createAssetCheck(base.path, maxFileBytes);
  };
  mounted.set(serveStatic, (request, reply) => {
    // Keep encoded segments intact for the path validator, even under nested routers.
    const prefixSegments = request.route.split("/").length - 1;
    const suffix = request.path.split("/").slice(prefixSegments).join("/");
    return servePath(request, reply, "/" + suffix);
  });
  return serveStatic;
}
