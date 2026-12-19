import { useEffect, useRef, useState } from "react";
import { Icon, Symbols } from "./Icons.jsx";
import { Hero, Cursor } from "./Hero.jsx";
import { project } from "../pages.js";
import { Architecture } from "./Architecture.jsx";
import { Documentation, Examples } from "./Guides.jsx";

const sections = ["Home", "Architecture", "Documentation", "Examples"];

function Brand() {
  return (
    <a className="brand" href="#home" aria-label="Orbyte home">
      <img src="assets/brand/mark.svg" width="54" height="36" alt="" />ORBYTE
    </a>
  );
}

function Header() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("Home");
  const menu = useRef(null);
  const toggle = useRef(null);

  useEffect(() => {
    const targets = sections.slice(1).reverse().map((name) => ({
      name, element: document.getElementById(name.toLowerCase()),
    }));
    function update() {
      setActive(targets.find(({ element }) => element.getBoundingClientRect().top <= 120)?.name ?? "Home");
    }
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    if (open) menu.current.querySelector("a").focus({ preventScroll: true });
  }, [open]);

  return (
    <header onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
    }} onKeyDown={(e) => {
      if (e.key === "Escape" && open) {
        setOpen(false);
        toggle.current.focus();
      }
    }}>
      <div className="wrap bar">
        <Brand />
        <nav ref={menu} id="links" className={open ? "open" : ""} aria-label="Main">
          {sections.map((name) => (
            <a key={name} href={"#" + name.toLowerCase()} onClick={() => setOpen(false)}
              aria-current={active === name ? "location" : undefined}>{name}</a>
          ))}
        </nav>
        <a className="btn git" href="https://github.com/exehassan94-ops/Orbyte">
          <Icon name="github" /> GitHub <Icon name="out" />
        </a>
        <button ref={toggle} className="toggle" aria-label="Toggle navigation" aria-expanded={open}
          aria-controls="links" onClick={() => setOpen(!open)}><Icon name="menu" /></button>
      </div>
    </header>
  );
}

function Overview() {
  return (
    <section className="band" id="overview">
      <div className="wrap two">
        <div><span className="label">01 / Overview</span><h2>What is Orbyte?</h2></div>
        <div className="copy">
          <p>A web server listens for requests and sends back a page, a file or data. When your browser asks for a page, TCP delivers the bytes in order. HTTP tells each side what those bytes mean.</p>
          <p>{project.developer} built the Orbyte HTTP server in JavaScript and published it as <a href={project.npm}><code>{project.packageName}</code></a> on npm. Follow a request from the first byte to the final response in the <a href={project.repository + "/tree/main/src"}><code>Orbyte source</code></a>.</p>
          <a className="text-link" href={project.overview}>How Orbyte works <Icon name="arrow" /></a>
        </div>
      </div>
    </section>
  );
}

function Roadmap() {
  return (
    <section className="band" id="roadmap">
      <div className="wrap two">
        <div>
          <span className="label">05 / Roadmap</span>
          <h2>Engine status.</h2>
          <p><a href="https://www.npmjs.com/package/orbyte-server/v/0.3.1">Orbyte v0.3.1</a> improves static file requests, cancellation and response memory use.</p>
          <a className="text-link" href="https://github.com/exehassan94-ops/Orbyte/issues">
            Report an issue <Icon name="out" />
          </a>
        </div>
        <div>
          <details>
            <summary className="milestone"><span>01–04</span>TCP and HTTP/1.1 engine<small>Built</small></summary>
            <p>Accept TCP connections, parse fixed-length or chunked requests and send ordered replies over persistent connections.</p>
          </details>
          <details>
            <summary className="milestone"><span>05–07</span>Static files, routing and middleware<small>Built</small></summary>
            <p>Stream static files, match named route parameters and compose JSON parsing, request logging and CORS middleware.</p>
          </details>
          <details>
            <summary className="milestone"><span>08–10</span>Configuration, TLS and performance<small>Built</small></summary>
            <p>Enable TLS 1.3, tune deadlines and size limits, and compare throughput with local benchmarks.</p>
          </details>
          <details>
            <summary className="milestone"><span>11–12</span>Documentation and release checks<small>Built</small></summary>
            <p>Read the developer guides and verify package contents and installation in an isolated project.</p>
          </details>
          <details>
            <summary className="milestone"><span>v0.1.0</span>First public npm release<small>Published</small></summary>
            <p>Orbyte’s first preview supports Node.js 22 and later. <a href="https://www.npmjs.com/package/orbyte-server/v/0.1.0">View v0.1.0 on npm <Icon name="out" /></a></p>
          </details>
          <details>
            <summary className="milestone"><span>v0.1.1</span>TypeScript and developer tooling<small>Published</small></summary>
            <p>This release fixes <code>npm run dev</code> in the repository, improves npm search keywords and adds a <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/SECURITY.md">security policy</a>. The JavaScript engine is unchanged. <a href="https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.1.1">Release notes <Icon name="out" /></a></p>
          </details>
          <details>
            <summary className="milestone"><span>v0.2.0</span>Static files and HTTP uploads<small>Published</small></summary>
            <p>Use <a href="https://github.com/exehassan94-ops/Orbyte/blob/main/docs/static-files.md">createStaticHandler</a> to serve UTF-8 web assets. This release also supports 100 Continue, fixes small-chunk uploads and logs handler errors on the server. <a href="https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.2.0">Release notes <Icon name="out" /></a></p>
          </details>
          <details>
            <summary className="milestone"><span>v0.2.1</span>Ports, routing and file downloads<small>Published</small></summary>
            <p>Pass <code>process.env.PORT</code> directly to <code>app.listen</code>. This release also improves error handling and adds HTTP/1.0, cache validation and single byte ranges. <a href="https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.2.1">Release notes <Icon name="out" /></a></p>
          </details>
          <details>
            <summary className="milestone"><span>v0.3.0</span>Streaming uploads and diagnostics<small>Published</small></summary>
            <p>Enable <code>streamBodies</code> to read uploads incrementally or use <code>onEvent</code> to monitor requests and timeouts. <a href="https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.3.0">Release notes <Icon name="out" /></a></p>
          </details>
          <details>
            <summary className="milestone"><span>v0.3.1</span>Static files, cancellation and memory<small>Latest</small></summary>
            <p>Orbyte checks file preconditions before serving ranges, stops middleware dispatch after cancellation and reduces copying for UTF-8 responses. <a href="https://github.com/exehassan94-ops/Orbyte/releases/tag/v0.3.1">Release notes <Icon name="out" /></a></p>
          </details>
        </div>
      </div>
    </section>
  );
}

// Public contact details appear in both the generated HTML and the browser bundle.
const developer = {
  name: project.developer,
  email: "exehassan62@gmail.com",
  phone: "+91 922 526 7596",
};

function Footer() {
  return (
    <footer>
      <div className="wrap">
        <div className="foot">
          <div className="signature">
            <Brand />
            <p>An open-source HTTP/1.1 server built on TCP with JavaScript and Node.js.</p>
            <a className="repo-link" href="https://github.com/exehassan94-ops/Orbyte">
              <Icon name="github" /> View on GitHub <Icon name="out" />
            </a>
          </div>
          <div>
            <strong>Explore</strong>
            <a href="#architecture">Architecture</a>
            <a href="#documentation">Documentation</a>
            <a href="#examples">Examples</a>
            <a href="#roadmap">Roadmap</a>
          </div>
          <address>
            <strong>Developer</strong>
            <span>{developer.name}</span>
            <a href={`mailto:${developer.email}`}>{developer.email}</a>
            <a href={`tel:${developer.phone.replaceAll(" ", "")}`}>{developer.phone}</a>
          </address>
          <a className="back-top" href="#home" aria-label="Back to top"><Icon name="arrow" /></a>
        </div>
        <div className="legal">
          <span>&copy; 2026 {developer.name}</span>
          <a href="notices.txt">Third-party notices</a>
          <a rel="license" href="LICENSE.txt">MIT License</a>
        </div>
      </div>
    </footer>
  );
}

export function App() {
  return (
    <>
      <Symbols />
      <a className="skip" href="#main">Skip to content</a>
      <Header />
      <main id="main">
        <Hero />
        <Overview />
        <Architecture />
        <Documentation />
        <Examples />
        <Roadmap />
      </main>
      <Footer />
      <Cursor />
    </>
  );
}
