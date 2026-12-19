import { attachTrail, dotCount } from "./cursor.js";
import { useEffect, useRef } from "react";
import { Icon } from "./Icons.jsx";

export function Hero() {
  const hero = useRef(null);
  useEffect(() => {
    // Keep each fragment within its own safe area on wide screens.
    for (const part of hero.current.querySelectorAll(".fragment")) {
      part.style.setProperty("--dx", (Math.random() - .5) * 3 + "vw");
      part.style.setProperty("--dy", (Math.random() - .5) * 3 + "vh");
    }
  }, []);

  return (
    <section className="hero" aria-labelledby="headline" ref={hero}>
      <div className="machine">
        <img src="assets/server.svg" width="1600" height="360" fetchPriority="high"
          alt="Three animated server units bearing the Orbyte mark" />
      </div>
      <div className="scatter">
        <h1 id="headline">
          <span className="fragment start">Orbyte <br />server,</span>{" "}
          <span className="fragment end">built from the <br /><em>ground up.</em></span>
        </h1>
        <div className="fragment intro">
          <p>Orbyte is a JavaScript web framework for Node.js with its own HTTP/1.1 server built on TCP.</p>
          <a className="btn" href="#documentation"><Icon name="book" /> Read Documentation</a>
        </div>
        <div className="fragment explore">
          <p>Explore networking, HTTP internals and a developer-friendly server framework.</p>
          <a className="btn primary" href="#overview">Explore Orbyte <Icon name="arrow" /></a>
        </div>
      </div>
    </section>
  );
}

export function Cursor() {
  const cursor = useRef(null);

  useEffect(() => attachTrail(cursor.current), []);

  return (
    <div ref={cursor} className="trail" aria-hidden="true" hidden>
      {Array.from({ length: dotCount }, (_, i) => <i key={i} />)}
    </div>
  );
}
