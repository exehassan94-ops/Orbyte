import { HandlerTimeout } from "./handler-deadline.js";
import { empty } from "./response.js";
import { log } from "../transport/log.js";

const statusByCode = new Map([
  ["BODY_TOO_LARGE", 413], ["LINE_TOO_LONG", 414],
  ["UNSUPPORTED_EXPECTATION", 417], ["HEADERS_TOO_LARGE", 431],
  ["TOO_MANY_FIELDS", 431], ["UNSUPPORTED_TARGET_FORM", 501],
  ["UNSUPPORTED_TRANSFER_ENCODING", 501], ["UNSUPPORTED_VERSION", 505],
]);

// Only the parser supplies protocol codes. Application errors are untrusted.
export function protocolFailure(code) {
  return finalError(statusByCode.get(code) ?? 400);
}

function finalError(status) {
  return { status, close: true, wire: empty({ status, close: true }) };
}

export function logHandlerFailure(logger, error) {
  const timeout = error instanceof HandlerTimeout;
  const code = timeout ? "HANDLER_TIMEOUT" : "HANDLER_FAILED";
  const message = timeout ? "[Orbyte] Handler timed out" : "[Orbyte] Request handler failed";
  // Custom diagnostic sinks retain the original error for private debugging.
  if (logger === console && process.env.NODE_ENV !== "development") log(logger, "error", message, code);
  else log(logger, "error", message, error, code);
  return timeout;
}

export function handlerFailure(logger, error) {
  const timeout = logHandlerFailure(logger, error);
  return finalError(timeout ? 503 : 500);
}
