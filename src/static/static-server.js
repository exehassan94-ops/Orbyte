import { constants as fsFlags } from "node:fs";
import { open } from "node:fs/promises";
import { constants as bufferLimits } from "node:buffer";
import { createPathResolver, StaticPathError } from "../security/path-validator.js";
import { mimeType } from "./mime-types.js";

async function readAsset(path, limit) {
  const file = await open(path, fsFlags.O_RDONLY | (fsFlags.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) return null;

    // Bound allocation and reads even if a file grows after stat.
    const data = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (!bytesRead) throw new Error("Static file changed during read");
      offset += bytesRead;
    }
    return data;
  } finally {
    await file.close();
  }
}

export async function createStaticHandler(root, { maxFileBytes = 8 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxFileBytes) || maxFileBytes < 0 ||
      maxFileBytes > bufferLimits.MAX_LENGTH) {
    throw new RangeError("Invalid maxFileBytes");
  }
  const resolvePath = await createPathResolver(root);

  return async function serveStatic(request, reply) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.empty({ status: 405, headers: { Allow: "GET, HEAD" } });
    }

    try {
      // Resolve the index through the same checks as an explicit file request.
      const path = request.path.endsWith("/") ? request.path + "index.html" : request.path;
      const entry = await resolvePath(path);
      if (entry.kind !== "file") return reply.empty({ status: 404 });
      const bytes = await readAsset(entry.path, maxFileBytes);
      if (!bytes) return reply.empty({ status: 404 });
      return reply.binary(bytes, mimeType(entry.path), {
        headers: { "X-Content-Type-Options": "nosniff" },
      });
    } catch (error) {
      if (error instanceof StaticPathError && error.code !== "FILESYSTEM_ERROR") {
        return reply.empty({ status: error.code === "INVALID_PATH" ? 400 : 404 });
      }
      if (["ENOENT", "ENOTDIR", "EISDIR", "ELOOP", "EPERM", "EACCES"].includes(error.code)) {
        return reply.empty({ status: 404 });
      }
      throw error;
    }
  };
}
