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
          <span className="fragment start">The web <br />server,</span>{" "}
          <span className="fragment end">built from the <br /><em>ground up.</em></span>
        </h1>
        <div className="fragment intro">
          <p>Orbyte is an independent HTTP server implementation engineered with JavaScript and Node.js.</p>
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

const dotCount = 12;

export function Cursor() {
  const cursor = useRef(null);

  useEffect(() => {
    const media = matchMedia("(pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)");
    const layer = cursor.current;
    const dots = [...layer.children];
    const history = [];
    let frame = 0;

    function hide() {
      layer.hidden = true;
      history.length = 0;
      cancelAnimationFrame(frame);
      frame = 0;
    }

    // Sample the actual path every 15 ms, independent of display refresh rate.
    function draw() {
      const now = performance.now();
      const newest = history.at(-1);
      if (now - newest.time >= dotCount * 15) return hide();
      let index = history.length - 1;
      for (let i = 0; i < dots.length; i++) {
        const time = now - (i + 1) * 15;
        while (index > 0 && history[index].time > time) index--;
        const dot = dots[i];
        dot.hidden = time < history[0].time || time >= newest.time;
        if (dot.hidden) continue;
        const a = history[index];
        const b = history[index + 1];
        const fraction = (time - a.time) / (b.time - a.time);
        const x = a.x + (b.x - a.x) * fraction;
        const y = a.y + (b.y - a.y) * fraction;
        dot.style.transform = `translate3d(${x}px,${y}px,0) scale(${1 - i * .055})`;
      }
      if (index > 0) history.splice(0, index);
      frame = requestAnimationFrame(draw);
    }

    function move(event) {
      if (!media.matches || event.pointerType !== "mouse") return;
      history.push({ x: event.clientX, y: event.clientY, time: performance.now() });
      if (!frame) {
        layer.hidden = false;
        draw();
      }
    }

    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
    media.addEventListener("change", hide);
    return () => {
      hide();
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
      media.removeEventListener("change", hide);
    };
  }, []);

  return (
    <div ref={cursor} className="trail" aria-hidden="true" hidden>
      {Array.from({ length: dotCount }, (_, i) => <i key={i} />)}
    </div>
  );
}
