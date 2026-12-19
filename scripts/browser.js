import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createServer, createStaticHandler } from "../src/index.js";
import { pages } from "../playground/pages.js";

// Runs in the test harness only. The frames load the actual built pages.
async function checkPages() {
  const check = (ok, label) => {
    if (!ok) throw new Error(label);
  };
  const tick = () => new Promise(resolve => setTimeout(resolve, 100));
  await tick();
  for (const frame of document.querySelectorAll("iframe")) {
    const doc = frame.contentDocument;
    const label = frame.src + " at " + frame.width;
    check(doc.querySelectorAll("h1").length === 1, label + " heading");
    check(doc.querySelector('link[rel="stylesheet"]')?.sheet, label + " stylesheet");
    check(doc.documentElement.scrollWidth <= frame.clientWidth, label + " overflow");
    if (doc.location.pathname === "/404.html") {
      check(doc.querySelector("h1").textContent === "Page not found", label + " error title");
      check(doc.querySelector('a[href="/docs/"]')?.offsetWidth > 0, label + " recovery link");
      const speech = doc.querySelector(".speech");
      const before = speech.textContent;
      speech.click();
      check(before !== speech.textContent, label + " robot message");
      const pause = doc.querySelector(".pause");
      if (!pause.hidden) {
        pause.click();
        check(doc.querySelector(".robot.still"), label + " pause animation");
        pause.click();
        check(!doc.querySelector(".robot.still"), label + " resume animation");
      }
      const trail = doc.querySelector(".trail");
      check(trail.children.length === 12, label + " cursor dots");
      const win = frame.contentWindow;
      if (win.matchMedia("(pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)").matches) {
        doc.dispatchEvent(new win.PointerEvent("pointermove", { pointerType: "mouse", clientX: 60, clientY: 80 }));
        check(!trail.hidden, label + " active cursor");
        doc.dispatchEvent(new win.Event("pointerleave"));
        check(trail.hidden, label + " cursor cleanup");
      }
      continue;
    }
    if (doc.location.pathname !== "/") {
      check(doc.querySelector('nav [aria-current="page"]'), label + " breadcrumb");
      continue;
    }
    const labels = [...doc.querySelectorAll("[data-copy]")].map(button => button.ariaLabel);
    check(labels.includes("Copy Orbyte installation command") &&
      labels.includes("Copy JavaScript example"), label + " copy labels");
    for (const group of [".steps", ".modes"]) {
      const next = doc.querySelectorAll(group + " button")[1];
      check(next?.ariaPressed === "false", label + group + " initial state");
      next.click();
      await tick();
      check(next.ariaPressed === "true", label + group + " selection");
    }
    if (frame.clientWidth < 500) {
      const toggle = doc.querySelector(".toggle");
      check(toggle.offsetWidth > 0, label + " mobile navigation");
      toggle.click();
      await tick();
      check(toggle.ariaExpanded === "true", label + " open menu");
      toggle.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await tick();
      check(toggle.ariaExpanded === "false" && doc.activeElement === toggle, label + " close menu");
    }
  }
}

const browser = process.env.CHROME_BIN || (process.platform === "win32"
  ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "google-chrome");
const root = fileURLToPath(new URL("../playground/dist/", import.meta.url));
const serve = await createStaticHandler(root);
const frames = [...pages, { path: "/404.html" }].flatMap(({ path }) => [390, 1440].map(width =>
  `<iframe src="${path}" width="${width}" height="900"></iframe>`));
const app = createServer({ host: "127.0.0.1", port: 0 });
app.use((req, res) => {
  if (req.path === "/browser-check") {
    return res.html(`<!doctype html><body><output>pending</output>${frames.join("")}
      <script>window.onload = () => (${checkPages})().then(
        () => document.querySelector("output").textContent = "passed",
        error => document.querySelector("output").textContent = String(error)
      )</script>`);
  }
  return serve(req, res);
});
const profile = await mkdtemp(join(tmpdir(), "orbyte-browser-"));
try {
  const { address } = await app.listen();
  const { stdout, stderr } = await promisify(execFile)(browser, [
    "--headless", "--no-first-run", "--disable-background-networking",
    "--user-data-dir=" + profile, "--virtual-time-budget=6000", "--dump-dom",
    "http://127.0.0.1:" + address.port + "/browser-check",
  ], { timeout: 60000, windowsHide: true });
  const result = stdout.match(/<output>(.*?)<\/output>/)?.[1];
  if (result !== "passed") throw new Error("Browser regression: " + (result || stdout.slice(0, 300) || stderr.slice(-400)));
  console.log("Browser checks passed for " + frames.length + " page and viewport combinations.");
} finally {
  await app.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
