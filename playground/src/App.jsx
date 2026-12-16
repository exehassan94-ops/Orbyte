import { useEffect, useRef, useState } from "react";
import { Icon, Symbols } from "./Icons.jsx";
import { Hero, Cursor } from "./Hero.jsx";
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
          <p>Orbyte builds that exchange from a TCP socket in JavaScript. You can follow each step in the source, from the first byte to the final response, or start with a single route.</p>
          <a className="text-link" href="https://github.com/exehassan94-ops/Orbyte/tree/main/src">Browse the engine <Icon name="out" /></a>
        </div>
      </div>
    </section>
  );
}

function Roadmap() {
  return (
    <section className="band" id="roadmap">
      <div className="wrap two">
        <div><span className="label">05 / Roadmap</span><h2>Engine status.</h2><p>All twelve core development phases are implemented. Orbyte is still in development at version 0.0.0.</p></div>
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
          <div className="milestone"><span>Next</span>First public npm release<small>Planned</small></div>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer>
      <div className="wrap">
        <div className="foot">
          <div><Brand /><p>Independent HTTP/1.1 server for Node.js.</p></div>
          <div><strong>Project</strong><a href="#documentation">Documentation</a><a href="#examples">Examples</a><a href="https://github.com/exehassan94-ops/Orbyte">GitHub <Icon name="out" /></a></div>
          {/* Replace sample contact details before launch. */}
          <div><strong>Developer. </strong><span>A. Obaid</span><span>exehassan62@gmail.com</span><span>+91 922 526 7596</span></div>
        </div>
        <div className="legal">Orbyte &copy; 2026 A. Obaid <a href="notices.txt">Third-party notices</a> <a rel="license" href="LICENSE.txt">MIT License</a></div>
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
