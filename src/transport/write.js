const MAX_WRITE_BYTES = 64 * 1024;

// One deadline covers all slices of a buffered write, even for slow readers.
export function write(socket, wire, timeoutMs, report) {
  return new Promise((resolve, reject) => {
    let deadline;
    let settled = false;
    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      socket.off("close", disconnected);
      socket.off("drain", drained);
      if (error) reject(error);
      else resolve();
    }
    function disconnected() {
      finish(new Error("Client disconnected during write"));
    }
    if (socket.destroyed) return disconnected();
    socket.once("close", disconnected);
    if (timeoutMs) {
      deadline = setTimeout(() => {
        // A partial response cannot be replaced with another HTTP status.
        finish(new Error("Response write timed out"));
        report?.({ type: "timeout", phase: "write" });
        socket.destroy();
      }, timeoutMs);
    }
    let offset = 0;
    let waitingForDrain = false;
    let written = false;
    function drained() {
      waitingForDrain = false;
      if (written) writeNext();
    }
    function onWrite(error) {
      if (error) return finish(error);
      written = true;
      if (!waitingForDrain) writeNext();
    }
    function writeNext(error) {
      if (settled) return;
      if (error || offset === wire.length) return finish(error);
      if (socket.destroyed) return disconnected();
      const start = offset;
      offset = Math.min(start + MAX_WRITE_BYTES, wire.length);
      try {
        const part = start === 0 && offset === wire.length ? wire : wire.subarray(start, offset);
        written = false;
        // Either notification can arrive first. Never advance twice.
        waitingForDrain = !socket.write(part, onWrite);
        if (waitingForDrain) {
          socket.once("drain", drained);
          report?.({ type: "backpressure", bytes: part.length });
        }
      } catch (failure) {
        finish(failure);
      }
    }
    writeNext();
  });
}
