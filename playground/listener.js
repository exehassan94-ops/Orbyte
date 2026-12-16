export function websiteConfig(env, localPort = "3000") {
  const render = env.RENDER === "true";
  const port = render ? env.PORT : localPort;
  if (!port || !/^\d+$/.test(port) || Number(port) > 65535 || (render && Number(port) === 0)) {
    throw new RangeError("Expected a valid website port");
  }
  return {
    buildOnStart: !render,
    host: render ? "0.0.0.0" : "127.0.0.1",
    port: Number(port),
  };
}
