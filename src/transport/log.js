// Transport diagnostics must never interrupt socket handling or cleanup.
export function log(logger, level, ...args) {
  try {
    const result = logger[level](...args);
    if (result?.then) Promise.resolve(result).catch(() => {});
  } catch {
    // A failed sink cannot safely report its own errors.
  }
}
