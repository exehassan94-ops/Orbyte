# Quick start

After [installation](installation.md), save the following as `hello.mjs`
beside `package.json`. Use a free port and stop any earlier example first.

```js
import { createServer, json } from "orbyte-server";

const app = createServer();
app.get("/", (_, res) => res.text("Hello from Orbyte"));
app.post("/greet", json({ limit: 4096 }), (req, res) => {
  if (!req.is("application/json")) return res.empty({ status: 415 });
  const name = req.body?.name;
  if (typeof name !== "string" || !name.trim()) {
    return res.status(422).json({ error: "Provide a name" });
  }
  res.json({ greeting: "Hello, " + name.trim() });
});

await app.listen(8080);
process.once("SIGINT", () => app.close());
```

Run `node hello.mjs`. Open [the home page](http://127.0.0.1:8080/) to see
`Hello from Orbyte`. In a second terminal, send a POST using Node as a client.

```sh
node --input-type=module -e "const r = await fetch('http://127.0.0.1:8080/greet', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({name:'Ada'})}); console.log(r.status, await r.text())"
```

Expect `200 {"greeting":"Hello, Ada"}`. Change `'Ada'` to `''` to see the
422 response. Invalid JSON triggers 400 before the handler runs.
Stop the server with Ctrl+C.

Continue with [routing](routing.md) or look up a [request field](api.md#request).
