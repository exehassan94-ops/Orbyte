import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons.jsx";

const commands = "npm install orbyte-server";

const examples = [
  ["Hello", "/", "/", 'res.text("Hello from Orbyte!");'],
  ["Routing", "/users/42", "/users/:id", "res.json({ id: req.params.id });"],
  ["JSON", "/health", "/health", 'res.json({ status: "ok" });'],
];

function Editor({ children, code, copyTarget }) {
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
        <button data-copy="" aria-label={label + " " + copyTarget} onClick={copy}>
          <Icon name="copy" /><span aria-live="polite">{label}</span>
        </button>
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
            <h3>01 &nbsp; Install Orbyte</h3>
            <p>Use Node.js 22 or later. Run this command in your project directory. Using TypeScript? See the <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md#typescript">typed handler example</a>.</p>
          </div>
          <Editor code={commands} copyTarget="Orbyte installation command">Terminal</Editor>
        </div>
        <div className="two guide">
          <div>
            <h3>02 &nbsp; Run the Hello example</h3>
            <p>Save the <a href="#examples">Hello example</a> as <code>app.mjs</code> and run <code>node app.mjs</code>. Open <code>http://127.0.0.1:8080/</code> to see “Hello from Orbyte!”. Press Ctrl+C to stop the server.</p>
          </div>
          <div className="references">
            <a href="/docs/">All guides <Icon name="arrow" /></a>
            <a href="/docs/getting-started/">Getting started <Icon name="arrow" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/installation.md">Installation <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/api.md">API reference <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/configuration.md">Configuration <Icon name="out" /></a>
            <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/https.md">HTTPS <Icon name="out" /></a>
            <a href="/docs/routing/">Routing <Icon name="arrow" /></a>
            <a href="/docs/middleware/">Middleware <Icon name="arrow" /></a>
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
          <p>Save an example as <code>app.mjs</code> in your project directory. Run <code>node app.mjs</code> and open the path below.</p>
          <code id="endpoint" aria-live="polite">GET {endpoint}</code>
        </div>
        <Editor code={code} copyTarget="JavaScript example">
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
