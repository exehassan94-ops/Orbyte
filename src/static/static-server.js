import { constants as fsFlags } from "node:fs";
import { open } from "node:fs/promises";
import { createPathResolver, StaticPathError } from "../security/path-validator.js";
import { mimeType } from "./mime-types.js";

async function sendAsset(path, limit, reply) {
  const file = await open(path, fsFlags.O_RDONLY | (fsFlags.O_NOFOLLOW ?? 0));
  let transferred = false;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1 || info.size > limit) {
      return reply.empty({ status: 404 });
    }
    reply.file(file, info.size, {
      "Content-Type": mimeType(path),
      "X-Content-Type-Options": "nosniff",
    });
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

  return async function serveStatic(request, reply) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply.empty({ status: 405, headers: { Allow: "GET, HEAD" } });
    }

    try {
      // Resolve the index through the same checks as an explicit file request.
      const path = request.path.endsWith("/") ? request.path + "index.html" : request.path;
      const entry = await resolvePath(path);
      if (entry.kind !== "file") return reply.empty({ status: 404 });
      await sendAsset(entry.path, maxFileBytes, reply);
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
