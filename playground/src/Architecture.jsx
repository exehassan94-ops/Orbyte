import { useState } from "react";
import { Icon } from "./Icons.jsx";

const stages = [
  ["Browser", "Your browser asks for the home page. The method names the action and the path identifies the resource.", "GET / HTTP/1.1"],
  ["TCP connection", "The browser opens a TCP connection. Orbyte receives an ordered stream of bytes. A single request can arrive in several pieces.", "127.0.0.1 → port 8080"],
  ["HTTP parser", "Orbyte reads the request line, checks headers and waits for the complete body, if any. It keeps leftover bytes for the next request.", 'method = "GET"   path = "/"'],
  ["Request handler", "The server adds request helpers and prepares a reply object. A deadline limits how long it waits for application code.", 'req.get("Host") → localhost:8080'],
  ["Routing engine", "The router finds the matching path and method. Exact paths take priority over routes with parameters.", 'app.get("/", handler)'],
  ["Middleware", "Global middleware runs before the route functions. Each function can continue with next() or supply a response.", "logger() → next() → handler"],
  ["Response engine", "The response engine calculates the body length in bytes and writes the HTTP status, headers and content to the socket.", "HTTP/1.1 200 OK"],
  ["Browser", "The browser reads the response and displays the text. It can reuse the TCP connection for another request.", "Hello from Orbyte!"],
];

const number = (value) => String(value).padStart(2, "0");

export function Architecture() {
  const [step, setStep] = useState(0);
  const [name, explanation, wire] = stages[step];
  const move = (delta) => setStep((current) => (current + delta + stages.length) % stages.length);

  return (
    <section className="band" id="architecture">
      <div className="wrap">
        <span className="label">02 / Architecture</span>
        <h2>Follow a request.</h2>
        <p>Step through a GET request from your browser to Orbyte and back.</p>
        <div className="diagram">
          <div className="steps" aria-label="Request stages" role="group">
            {stages.map(([title], i) => (
              <button key={i} aria-label={number(i + 1) + " " + title}
                aria-pressed={step === i} onClick={() => setStep(i)}>
                <span>{number(i + 1)}</span>{title}
              </button>
            ))}
          </div>
          <div className="detail">
            <div aria-live="polite">
              <span className="label" id="step">{number(step + 1)} / {number(stages.length)}</span>
              <h3 key={step}>{name}</h3>
              <p id="explain">{explanation}</p>
              <code id="wire">{wire}</code>
            </div>
            <div className="controls">
              <button className="btn" id="previous" aria-label="Previous stage" onClick={() => move(-1)}>
                <Icon name="arrow" />
              </button>
              <button className="btn" id="next" onClick={() => move(1)}>Next stage <Icon name="arrow" /></button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
