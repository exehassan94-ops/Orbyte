import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons.jsx";

const commands = `git clone https://github.com/exehassan94-ops/Orbyte.git
cd Orbyte
node examples/basic-server/server.js`;

const examples = [
  ["Hello", "/", "/", 'res.text("Hello from Orbyte!");'],
  ["Routing", "/users/42", "/users/:id", "res.json({ id: req.params.id });"],
  ["JSON", "/health", "/health", 'res.json({ status: "ok" });'],
];

function Editor({ children, code }) {
  const [label, setLabel] = useState("Copy");
  const timer = useRef();
  const source = useRef();
  useEffect(() => {
    setLabel("Copy");
    return () => clearTimeout(timer.current);
  }, [code]);

  async function copy() {
    const node = source.current;
    try {
      await navigator.clipboard.writeText(code);
      if (node.textContent !== code) return;
      setLabel("Copied");
    } catch {
      if (!source.current || node.textContent !== code) return;
      const range = document.createRange();
      range.selectNodeContents(source.current);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      setLabel("Selected");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setLabel("Copy"), 2000);
  }

  return (
    <div className="editor">
      <div className="toolbar">
        {children}
        <button data-copy="" onClick={copy}><Icon name="copy" /><span aria-live="polite">{label}</span></button>
      </div>
      <pre tabIndex={0} aria-label={code === commands ? "Terminal commands" : "JavaScript example"}><code ref={source} id={code === commands ? undefined : "source"}>{
        code.split(/("[^"]*"|\b(?:import|from|const|await)\b)/g).map((token, index) => {
          if (token.startsWith('"')) return <i key={index}>{token}</i>;
          return index % 2 ? <b key={index}>{token}</b> : token;
        })
      }</code></pre>
    </div>
  );
}

export function Documentation() {
  return (
    <section className="band" id="documentation">
      <div className="wrap">
        <span className="label">03 / Documentation</span><h2>Start a server.</h2>
        <div className="two guide">
          <div>
            <h3>01 &nbsp; Get the source</h3>
            <p>Use Node.js 22 or later. Clone Orbyte and run the example from the checkout. No dependency installation is required.</p>
          </div>
          <Editor code={commands}>Terminal</Editor>
        </div>
        <div className="two guide">
          <div>
            <h3>02 &nbsp; Open the page</h3>
            <p>Visit <a href="http://127.0.0.1:8080/">127.0.0.1:8080</a> to see “Welcome to Orbyte!”. Press Ctrl+C to stop the example before running another server.</p>
          </div>
          <div className="references">
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/installation.md">Installation <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md">API reference <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/configuration.md">Configuration <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/https.md">HTTPS <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/routing.md">Routing <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/middleware.md">Middleware <Icon name="out" /></a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Examples() {
  const [mode, setMode] = useState(0);
  const [, endpoint, route, action] = examples[mode];
  const code = `import { createServer } from "orbyte-server";

const app = createServer();

app.get("${route}", (req, res) => {
  ${action}
});

await app.listen(8080);`;

  return (
    <section className="band" id="examples">
      <div className="wrap two">
        <div>
          <span className="label">04 / Examples</span>
          <h2>Write a route.</h2>
          <p>Save an example as <code>app.mjs</code> at the root of the checkout. Run <code>node app.mjs</code> and open the path below.</p>
          <code id="endpoint" aria-live="polite">GET {endpoint}</code>
        </div>
        <Editor code={code}>
          <div className="modes" role="group" aria-label="Examples">
            {examples.map(([name], index) => (
              <button key={name} aria-pressed={mode === index} onClick={() => setMode(index)}>{name}</button>
            ))}
          </div>
        </Editor>
      </div>
    </section>
  );
}
