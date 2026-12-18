export class HandlerTimeout extends Error {}

// Bound the wait for application work. The signal lets downstream I/O stop too.
export async function runHandler(handler, request, reply, socket, controller, timeoutMs) {
  const cancelled = Promise.withResolvers();
  function cancel(reason) {
    cancelled.reject(reason);
    controller.abort(reason);
  }
  const disconnect = () => cancel(new Error("Client disconnected"));
  socket.once("close", disconnect);
  socket.once("error", disconnect);
  const timer = timeoutMs
    ? setTimeout(() => cancel(new HandlerTimeout("Handler deadline exceeded")), timeoutMs)
    : undefined;
  try {
    if (socket.destroyed) {
      disconnect();
      return await cancelled.promise;
    }
    await Promise.race([handler(request, reply), cancelled.promise]);
  } finally {
    if (socket.destroyed) controller.abort(new Error("Client disconnected"));
    clearTimeout(timer);
    socket.off("close", disconnect);
    socket.off("error", disconnect);
  }
}
