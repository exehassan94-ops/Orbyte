import { openAsset, createAssetCheck, createPathResolver, StaticPathError } from "../security/path-validator.js";
import { mimeType } from "./mime-types.js";

function unchanged(request, tag, modified) {
  const tags = request.headers.get("if-none-match");
  if (tags) {
    return tags.some(line => line.split(",").some(value => {
      const item = value.trim();
      return item === "*" || item.replace(/^W\//, "") === tag;
    }));
  }
  const dates = request.headers.get("if-modified-since");
  if (dates?.length !== 1) return false;
  const date = new Date(dates[0]);
  return dates[0] === date.toUTCString() && modified <= date;
}

// Ignore malformed or multipart requests. Only valid unsatisfiable ranges get 416.
function byteRange(request, size, tag) {
  const values = request.headers.get("range");
  if (request.method !== "GET" || values?.length !== 1) return null;
  const condition = request.headers.get("if-range");
  if (condition && (condition.length !== 1 || condition[0] !== tag)) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(values[0]);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (match[1] && match[2] && end < start) return null;
  if (start >= size) return { unsatisfiable: true };
  return { start, end: Math.min(end, size - 1) };
}

async function sendAsset(path, matchesAsset, request, reply) {
  const file = await openAsset(path);
  let transferred = false;
  try {
    // Validate the handle that will be streamed, even if the path changed during open.
    const info = await file.stat({ bigint: true });
    const hash = await matchesAsset(path, info, file);
    if (!hash) {
      return reply.empty({ status: 404 });
    }
    const modified = new Date(Number(info.mtimeMs));
    modified.setUTCMilliseconds(0);
    const headers = {
      "Accept-Ranges": "bytes",
      ETag: '"' + hash + '"',
      "Last-Modified": modified.toUTCString(),
      "Cache-Control": "no-cache",
    };
    if (unchanged(request, headers.ETag, modified)) return reply.empty({ status: 304, headers });
    const size = Number(info.size);
    const range = byteRange(request, size, headers.ETag);
    if (range?.unsatisfiable) {
      return reply.empty({ status: 416, headers: { "Content-Range": "bytes */" + size } });
    }
    if (range) {
      reply.status(206);
      headers["Content-Range"] = "bytes " + range.start + "-" + range.end + "/" + size;
    }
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

export async function createStaticHandler(root, { maxFileBytes = 8 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes < 0) {
    throw new RangeError("Invalid maxFileBytes");
  }
  const resolvePath = await createPathResolver(root);
  const base = await resolvePath("/");
  let matchesAsset = await createAssetCheck(base.path, maxFileBytes);

  async function serveStatic(request, reply) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.empty({ status: 405, headers: { Allow: "GET, HEAD" } });
    }

    try {
      // Resolve the index through the same checks as an explicit file request.
      const path = request.path.endsWith("/") ? request.path + "index.html" : request.path;
      const entry = await resolvePath(path);
      if (entry.kind !== "file") return reply.empty({ status: 404 });
      await sendAsset(entry.path, matchesAsset, request, reply);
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
  return serveStatic;
}
