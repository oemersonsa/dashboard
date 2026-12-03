/* ═══════════════════════════════════════════════════════════════
   ui/transitions.js — transições de entrada de telas e painéis
   Usa a Web Animations API para não conflitar com animações CSS
   existentes e respeitar "prefers-reduced-motion".
   O conteúdo entra com opacidade + desfoque (sem deslocar o layout)
   e uma barra de progresso no topo sinaliza a troca de página.
   ═══════════════════════════════════════════════════════════════ */

const running = new WeakMap();
let bar = null;
let barAnimation = null;

function playBar() {
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "page-transition-bar";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
  }

  barAnimation?.cancel();
  barAnimation = bar.animate(
    [
      { transform: "scaleX(0)", opacity: 1 },
      { transform: "scaleX(1)", opacity: 1, offset: 0.7 },
      { transform: "scaleX(1)", opacity: 0 }
    ],
    { duration: 560, easing: "cubic-bezier(0.4, 0, 0.2, 1)" }
  );
}

export function animatePageIn(element, { duration = 400, blur = 7 } = {}) {
  if (!element || typeof element.animate !== "function") return false;

  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  running.get(element)?.cancel();

  const frames = reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [
        { opacity: 0, filter: `blur(${blur}px)` },
        { opacity: 1, filter: "blur(0px)" }
      ];

  const animation = element.animate(frames, {
    duration,
    easing: "cubic-bezier(0.4, 0, 0.2, 1)"
  });

  running.set(element, animation);
  animation.addEventListener("finish", () => {
    if (running.get(element) === animation) running.delete(element);
  });

  if (!reduced) playBar();

  return true;
}
