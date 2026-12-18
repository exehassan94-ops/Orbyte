// Never pass a request, exception or socket to a metrics sink.
export function createReporter(onEvent) {
  if (!onEvent) return undefined;
  return event => {
    try {
      const result = onEvent(Object.freeze(event));
      if (result?.then) Promise.resolve(result).catch(() => {});
    } catch {
      // Telemetry failures must not change connection behavior.
    }
  };
}
