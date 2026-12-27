import { constants } from "node:buffer";

const serverKeys = new Set([
  "env",
  "host",
  "port",
  "limits",
  "tls",
  "logger",
  "logConnections",
  "streamBodies",
  "onEvent",
  "maxConnections",
  "maxConnectionsPerIp",
  "maxRequestsPerConnection",
  "idleTimeoutMs",
  "requestTimeoutMs",
  "headerTimeoutMs",
  "bodyTimeoutMs",
  "handlerTimeoutMs",
  "writeTimeoutMs",
  "shutdownTimeoutMs",
]);
const limitKeys = new Set([
  "maxLineBytes",
  "maxHeaderBytes",
  "maxFields",
  "maxBodyBytes",
]);

function validateKeys(value, allowed, label) {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw new TypeError("Expected a plain " + label + " object");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      throw new TypeError("Unsupported " + label + " option: " + key);
  }
}

function integer(value, source, fallback, min, max = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) {
    if (source === undefined) return fallback;
    if (typeof source !== "string" || !/^\d+$/.test(source))
      throw new RangeError("Expected an unsigned decimal environment value");
    value = Number(source);
  }
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError("Expected an integer from " + min + " to " + max);
  }
  return value;
}

export function resolveConfig(options = {}) {
  validateKeys(options, serverKeys, "server");
  const { env = false, limits = {}, ...config } = options;
  if (
    config.streamBodies !== undefined &&
    typeof config.streamBodies !== "boolean"
  ) {
    throw new TypeError("streamBodies must be a boolean");
  }
  if (config.logConnections !== undefined && typeof config.logConnections !== "boolean") {
    throw new TypeError("logConnections must be a boolean");
  }
  const source = env === true ? process.env : env === false ? {} : env;
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("Expected env to be a boolean or environment object");
  }
  validateKeys(limits, limitKeys, "limits");
  if (config.onEvent !== undefined && typeof config.onEvent !== "function") {
    throw new TypeError("Expected an onEvent function");
  }
  if (
    config.logger !== undefined &&
    (typeof config.logger?.info !== "function" ||
      typeof config.logger?.error !== "function")
  ) {
    throw new TypeError("Expected logger.info and logger.error functions");
  }
  const host =
    config.host === undefined
      ? (source.ORBYTE_HOST ?? "127.0.0.1")
      : config.host;
  if (
    typeof host !== "string" ||
    !host ||
    host.trim() !== host ||
    /[\x00-\x20\x7f]/.test(host)
  )
    throw new TypeError("Invalid host");
  const port =
    typeof config.port === "string" && /^\d+$/.test(config.port)
      ? Number(config.port)
      : config.port;
  const timerMax = 2 ** 31 - 1;
  return {
    ...config,
    host,
    port: integer(port, source.ORBYTE_PORT, 8080, 0, 65535),
    maxConnectionsPerIp: integer(config.maxConnectionsPerIp, source.ORBYTE_MAX_CONNECTIONS_PER_IP, 0, 0),
    maxConnections: integer(
      config.maxConnections,
      source.ORBYTE_MAX_CONNECTIONS,
      100,
      1,
    ),
    maxRequestsPerConnection: integer(
      config.maxRequestsPerConnection,
      source.ORBYTE_MAX_REQUESTS_PER_CONNECTION,
      0,
      0,
    ),
    writeTimeoutMs: integer(
      config.writeTimeoutMs,
      source.ORBYTE_WRITE_TIMEOUT_MS,
      30000,
      0,
      timerMax,
    ),
    shutdownTimeoutMs: integer(
      config.shutdownTimeoutMs,
      source.ORBYTE_SHUTDOWN_TIMEOUT_MS,
      5000,
      0,
      timerMax,
    ),
    headerTimeoutMs: integer(config.headerTimeoutMs, source.ORBYTE_HEADER_TIMEOUT_MS, 0, 0, timerMax),
    bodyTimeoutMs: integer(config.bodyTimeoutMs, source.ORBYTE_BODY_TIMEOUT_MS, 0, 0, timerMax),
    requestTimeoutMs: integer(
      config.requestTimeoutMs,
      source.ORBYTE_REQUEST_TIMEOUT_MS,
      30000,
      0,
      timerMax,
    ),
    handlerTimeoutMs: integer(
      config.handlerTimeoutMs,
      source.ORBYTE_HANDLER_TIMEOUT_MS,
      30000,
      0,
      timerMax,
    ),
    idleTimeoutMs: integer(
      config.idleTimeoutMs,
      source.ORBYTE_IDLE_TIMEOUT_MS,
      15000,
      0,
      timerMax,
    ),
    limits: {
      maxLineBytes: integer(
        limits.maxLineBytes,
        source.ORBYTE_MAX_LINE_BYTES,
        8192,
        2,
        constants.MAX_LENGTH,
      ),
      maxHeaderBytes: integer(
        limits.maxHeaderBytes,
        source.ORBYTE_MAX_HEADER_BYTES,
        16384,
        2,
        constants.MAX_LENGTH,
      ),
      maxFields: integer(limits.maxFields, source.ORBYTE_MAX_FIELDS, 100, 1),
      maxBodyBytes: integer(
        limits.maxBodyBytes,
        source.ORBYTE_MAX_BODY_BYTES,
        1048576,
        0,
        constants.MAX_LENGTH,
      ),
    },
  };
}
