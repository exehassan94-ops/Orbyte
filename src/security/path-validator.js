import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { blockHash, streamFile } from "../static/file-stream.js";
import { lstat, open, opendir, realpath, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const DEVICE =
  /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;
const INVALID = /[\x00-\x1f\x7f<>:"/\\|?*]/;

export class StaticPathError extends Error {
  constructor(code) {
    super(code);
    this.name = "StaticPathError";
    this.code = code;
  }
}

function decodeSegment(encoded) {
  let name;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    throw new StaticPathError("INVALID_PATH");
  }
  // Validate before joining so path normalization cannot hide dot segments.
  if (
    !name ||
    name.startsWith(".") ||
    /[. ]$/.test(name) ||
    INVALID.test(name) ||
    DEVICE.test(name) ||
    /%[0-9a-f]{2}/i.test(name)
  ) {
    throw new StaticPathError("PATH_FORBIDDEN");
  }
  return name;
}

function segments(path) {
  if (typeof path !== "string" || !path.startsWith("/") || /[?#]/.test(path)) {
    throw new StaticPathError("INVALID_PATH");
  }
  if (path === "/") return [];
  const parts = path.slice(1).split("/");
  if (path.endsWith("/")) parts.pop();
  if (parts.length > 64) throw new StaticPathError("PATH_TOO_DEEP");
  return parts.map(decodeSegment);
}

// Capture identities during trusted setup, before accepting any requests.
// BigInt preserves the full filesystem identifiers, including on Windows.
function identity(info) {
  return [info.dev, info.ino, info.birthtimeNs, info.size].join(":");
}

function revision(info) {
  return info.ctimeNs + ":" + info.mtimeNs;
}

export function openAsset(path) {
  return open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
}

async function digest(file, info, blocks) {
  const hash = createHash("sha256");
  await streamFile(file, Number(info.size), chunk => {
    hash.update(chunk);
    blocks?.push(blockHash(chunk));
  });
  const after = await file.stat({ bigint: true });
  if (revision(after) !== revision(info) || identity(after) !== identity(info) || after.nlink !== 1n) {
    return null;
  }
  return hash.digest("base64url");
}

export async function createAssetCheck(base, maxFileBytes) {
  const files = new Map();
  async function scan(directory, depth) {
    for await (const entry of await opendir(directory)) {
      if (entry.name.startsWith(".")) continue;
      const path = join(directory, entry.name);
      const info = await lstat(path, { bigint: true });
      // Directory entries can label Windows cloud files as links; lstat distinguishes them.
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory() && depth < 64) {
        await scan(path, depth + 1);
      } else if (info.isFile() && info.nlink === 1n && info.size <= maxFileBytes) {
        if (info.ino === 0n) throw new Error("Static assets require stable file identifiers");
        const file = await openAsset(path);
        try {
          const current = await file.stat({ bigint: true });
          if (!current.isFile() || current.nlink !== 1n || identity(current) !== identity(info)) {
            throw new Error("Asset changed during scan");
          }
          const blocks = [];
          const hash = await digest(file, current, blocks);
          if (!hash) throw new Error("Asset changed during scan");
          files.set(path, { id: identity(current), revision: revision(current), hash, blocks, size: Number(current.size) });
        } finally {
          await file.close();
        }
      }
    }
  }
  await scan(base, 1);
  return async (path, info, file) => {
    const asset = files.get(path);
    if (!asset || !info.isFile() || info.nlink !== 1n || asset.id !== identity(info)) return null;
    if (asset.revision !== revision(info)) {
      if (await digest(file, info) !== asset.hash) return null;
      asset.revision = revision(info);
    }
    return asset;
  };
}

// Configure once with a trusted, stable directory. No file contents are read.
export async function createPathResolver(root) {
  if (typeof root !== "string" || !root.trim())
    throw new TypeError("Expected a static root");
  const base = await realpath(resolve(root));
  if (!(await stat(base)).isDirectory())
    throw new TypeError("Static root must be a directory");

  return async function resolveStaticPath(path) {
    const parts = segments(path);
    let current = base;
    let directory = true;
    try {
      for (const name of parts) {
        if (!directory) throw new StaticPathError("NOT_FOUND");
        current = join(current, name);
        const entry = await lstat(current);
        directory = entry.isDirectory();
        if (
          entry.isSymbolicLink() ||
          (!directory && (!entry.isFile() || entry.nlink > 1))
        ) {
          throw new StaticPathError("PATH_FORBIDDEN");
        }
      }
      if (!directory && path.endsWith("/"))
        throw new StaticPathError("NOT_FOUND");

      // Require the canonical path to match the validated components exactly.
      const canonical = await realpath(current);
      if (relative(base, canonical) !== parts.join(sep)) {
        throw new StaticPathError("PATH_FORBIDDEN");
      }
      return { path: canonical, kind: directory ? "directory" : "file" };
    } catch (error) {
      if (error instanceof StaticPathError) throw error;
      switch (error.code) {
        case "ENOENT":
        case "ENOTDIR":
          throw new StaticPathError("NOT_FOUND");
        case "ENAMETOOLONG":
          throw new StaticPathError("INVALID_PATH");
        case "EPERM":
        case "EACCES":
        case "ELOOP":
          throw new StaticPathError("PATH_FORBIDDEN");
        default:
          throw new StaticPathError("FILESYSTEM_ERROR");
      }
    }
  };
}
