export function validateMiddleware(stack) {
  if (!stack.length || stack.some((fn) => typeof fn !== "function")) {
    throw new TypeError("Expected one or more middleware functions");
  }
}

export async function runMiddleware(stack, req, res, failure) {
  const handlingError = arguments.length === 4;
  const signal = req.signal;
  async function dispatch(index, cause) {
    signal?.throwIfAborted();
    if (index === stack.length) {
      if (handlingError) throw cause;
      return;
    }
    let pending;
    let failedBeforeReply = false;
    let finished = false;
    function next(error) {
      if (finished || pending)
        throw new Error("next() may only be called once during middleware");
      if (res.prepared)
        throw new Error("Cannot call next() after preparing a response");
      if (handlingError) pending = dispatch(index + 1, error ?? cause);
      else
        pending = error == null ? dispatch(index + 1) : Promise.reject(error);
      // Observe rejections immediately, even when the caller omits await.
      pending.catch(() => {
        failedBeforeReply = !res.prepared;
      });
      return pending;
    }

    try {
      const handler = stack[index];
      if (handlingError) await handler(cause, req, res, next);
      else await handler(req, res, next);
    } catch (error) {
      if (handlingError && !pending && !res.prepared) {
        return dispatch(index + 1, error);
      }
      // Join already-started work before propagating an upstream failure.
      await pending?.catch(() => {});
      throw error;
    } finally {
      finished = true;
    }
    // A fire-and-forget next() must not race response delivery.
    try {
      await pending;
    } catch (error) {
      // A successful upstream catch may have supplied a replacement reply.
      if (!failedBeforeReply || !res.prepared) throw error;
    }
  }
  await dispatch(0, failure);
}
