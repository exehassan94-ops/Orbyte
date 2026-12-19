import { attachTrail, dotCount } from "./cursor.js";

const layer = document.querySelector(".trail");
for (let i = 0; i < dotCount; i++) layer.append(document.createElement("i"));
attachTrail(layer);

const scene = document.querySelector(".robot");
const bubble = scene.querySelector(".speech");
const line = bubble.querySelector("span");
const pause = scene.querySelector(".pause");
const head = scene.querySelector(".bot-head");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const mouse = matchMedia("(pointer: fine) and (hover: hover)");
const messages = [
  line.textContent,
  "404 — Even this page is ghosting you.",
  "404 — Somehow, we're both lost.",
  "404 — Not everything in life is meant to be found.",
  "404 — Your expectations were clearly too high.",
  "404 — This page doesn't exist just like your GIRLFRIEND.",
  "404 — Skill issue, honestly.",
  "404 — Wrong place, bestie.",
  "404 — We listen and we don't judge. Actually, we do.",
  "404 — Bro got rejected by a website",
  "404 — Go back before you lose more aura.",
];
let index = 0;
let timer;
let paused = false;
function speak() {
  index = (index + 1 + Math.floor(Math.random() * (messages.length - 1))) % messages.length;
  line.textContent = messages[index];
}
function look(event) {
  if (!mouse.matches || event.pointerType !== "mouse") return;
  const x = event.clientX / innerWidth - .5;
  const y = event.clientY / innerHeight - .5;
  head.style.transform = `translate(${12*x}px, ${8*y}px) rotate(${10*x}deg)`;
}
function syncMotion() {
  clearInterval(timer);
  document.removeEventListener("pointermove", look);
  pause.hidden = motion.matches;
  pause.textContent = paused ? "Play animation" : "Pause animation";
  const still = motion.matches || paused || document.hidden;
  scene.classList.toggle("still", still);
  if (still) {
    head.style.transform = "";
    return;
  }
  document.addEventListener("pointermove", look, { passive: true });
  timer = setInterval(speak, 6500);
}
pause.addEventListener("click", () => {
  paused = !paused;
  syncMotion();
});
bubble.disabled = false;
bubble.addEventListener("click", speak);
document.addEventListener("visibilitychange", syncMotion);
motion.addEventListener("change", syncMotion);
syncMotion();
speak();
