import { constants as fsFlags } from "node:fs";
import { open } from "node:fs/promises";
import { createAssetCheck, createPathResolver, StaticPathError } from "../security/path-validator.js";
import { mimeType } from "./mime-types.js";

async function sendAsset(path, matchesAsset, reply) {
  const flags = fsFlags.O_RDONLY | (fsFlags.O_NOFOLLOW ?? 0) | (fsFlags.O_NONBLOCK ?? 0);
  const file = await open(path, flags);
  let transferred = false;
  try {
    // Validate the handle that will be streamed, even if the path changed during open.
    const info = await file.stat({ bigint: true });
    if (!matchesAsset(path, info)) {
      return reply.empty({ status: 404 });
    }
    reply.file(file, Number(info.size), {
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
      await sendAsset(entry.path, matchesAsset, reply);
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
