export const dotCount = 12;

export function attachTrail(layer) {
  const media = matchMedia("(pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)");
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
}
