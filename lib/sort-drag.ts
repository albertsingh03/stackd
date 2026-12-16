/** Press-and-hold drag to reorder. Items lift, the others slide aside, the list auto-scrolls near the edges. */
type Opts = {
  /** Called when the hold succeeds, so the DOM is measured fresh. One entry per movable unit (a unit may span several elements). */
  getUnits: () => HTMLElement[][];
  from: number;
  scroller?: HTMLElement | null;
  immediate?: boolean;
  /** Added to <body> while dragging, so tall items can collapse. */
  bodyClass?: string;
  onDrop: (from: number, to: number) => void;
  onActive?: (on: boolean) => void;
};
const HOLD_MS = 320, SLOP = 9, EDGE = 90;

export function pressToSort(ev: { clientX: number; clientY: number; pointerId: number; pointerType?: string; button?: number }, o: Opts) {
  if (ev.button !== undefined && ev.button > 0) return;
  let off = 0, yRef = 0, active = false, ready = false, done = false, y = ev.clientY, timer: ReturnType<typeof setTimeout> | undefined, raf = 0;
  const x0 = ev.clientX, y0 = ev.clientY;
  let units: HTMLElement[][] = [], top: number[] = [], bottom: number[] = [], scroll0 = 0, gap = 0, to = o.from, h = 0, dragEls: HTMLElement[] = [];
  const getScroll = () => o.scroller ? o.scroller.scrollTop : window.scrollY;
  const stopTouch = (e: TouchEvent) => { if (active && e.cancelable) e.preventDefault(); };
  const noMenu = (e: Event) => { if (active) e.preventDefault(); };
  const css = (els: HTMLElement[], s: Partial<CSSStyleDeclaration>) => els.forEach(el => Object.assign(el.style, s));

  function begin() {
    active = true; o.onActive?.(true);
    const el0 = o.getUnits()[o.from]?.[0];
    const before = el0?.getBoundingClientRect().top ?? 0;
    if (o.bodyClass) document.body.classList.add(o.bodyClass);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (done) return;
      const after = el0?.getBoundingClientRect().top ?? 0;
      if (o.bodyClass && after !== before) { if (o.scroller) o.scroller.scrollTop += after - before; else window.scrollBy(0, after - before); }
      measure();
    }));
  }
  function measure() {
    units = o.getUnits();
    if (!units[o.from]) return finish(true);
    scroll0 = getScroll();
    top = units.map(u => Math.min(...u.map(e => e.getBoundingClientRect().top)) + scroll0);
    bottom = units.map(u => Math.max(...u.map(e => e.getBoundingClientRect().bottom)) + scroll0);
    h = bottom[o.from] - top[o.from];
    gap = units.length < 2 ? 0 : o.from < units.length - 1 ? top[o.from + 1] - bottom[o.from] : top[o.from] - bottom[o.from - 1];
    dragEls = units[o.from];
    { const r = dragEls[0].getBoundingClientRect(); const rb = dragEls[dragEls.length - 1].getBoundingClientRect(); off = y - (r.top + rb.bottom) / 2; yRef = y; }
    ready = true;
    document.body.style.userSelect = "none"; (document.body.style as CSSStyleDeclaration & { webkitUserSelect: string }).webkitUserSelect = "none";
    units.forEach((u, i) => { if (i !== o.from) css(u, { transition: "transform .18s ease", willChange: "transform" }); });
    css(dragEls, { transition: "none", position: "relative", zIndex: "60", boxShadow: "0 14px 34px rgba(0,0,0,.6)", willChange: "transform" });
    try { navigator.vibrate?.(12); } catch { /* not supported */ }
    tick();
  }
  function update() {
    const dy = y - yRef + off + (getScroll() - scroll0);
    const c = top[o.from] + h / 2 + dy;
    let t = o.from;
    units.forEach((_, i) => { const mid = (top[i] + bottom[i]) / 2; if (i < o.from && c < mid) t = Math.min(t, i); if (i > o.from && c > mid) t = Math.max(t, i); });
    to = t;
    css(dragEls, { transform: `translateY(${dy}px) scale(1.03)` });
    units.forEach((u, i) => {
      if (i === o.from) return;
      const s = o.from < to && i > o.from && i <= to ? -(h + gap) : o.from > to && i < o.from && i >= to ? h + gap : 0;
      css(u, { transform: s ? `translateY(${s}px)` : "" });
    });
  }
  function tick() {
    if (!active || !ready) return;
    const r = o.scroller ? o.scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    const up = y - r.top, down = r.bottom - y; let v = 0;
    if (up < EDGE) v = -Math.ceil(((EDGE - Math.max(up, 0)) / EDGE) * 18); else if (down < EDGE) v = Math.ceil(((EDGE - Math.max(down, 0)) / EDGE) * 18);
    if (v) { if (o.scroller) o.scroller.scrollTop += v; else window.scrollBy(0, v); }
    update();
    raf = requestAnimationFrame(tick);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== ev.pointerId) return;
    y = e.clientY;
    if (!active && Math.hypot(e.clientX - x0, e.clientY - y0) > SLOP) finish(true);
  }
  function up(e: PointerEvent) { if (e.pointerId === ev.pointerId) finish(false); }
  function cancel(e: PointerEvent) { if (e.pointerId === ev.pointerId) finish(true); }
  // Escape hatches: if the original pointer's up/cancel is lost (iOS can drop it when a
  // gesture is interrupted), any new touch/press or a backgrounded tab ends the drag
  // instead of leaving scrolling and taps swallowed forever.
  function otherDown(e: PointerEvent) { if (e.pointerId !== ev.pointerId) finish(true); }
  function hidden() { if (document.hidden) finish(true); }
  function finish(abort: boolean) {
    if (done) return; done = true;
    clearTimeout(timer); cancelAnimationFrame(raf);
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("pointerdown", otherDown, true); document.removeEventListener("visibilitychange", hidden);
    document.removeEventListener("touchmove", stopTouch); document.removeEventListener("contextmenu", noMenu);
    if (!active) return;
    if (o.bodyClass) document.body.classList.remove(o.bodyClass);
    if (!ready) { active = false; o.onActive?.(false); return; }
    document.body.style.userSelect = ""; (document.body.style as CSSStyleDeclaration & { webkitUserSelect: string }).webkitUserSelect = "";
    const target = abort ? o.from : to;
    const slot = target === o.from ? 0 : target > o.from ? bottom[target] - h - top[o.from] : top[target] - top[o.from];
    css(dragEls, { transition: "transform .16s ease", transform: `translateY(${slot}px)`, boxShadow: "" });
    setTimeout(() => {
      units.forEach(u => css(u, { transition: "", transform: "", position: "", zIndex: "", boxShadow: "", willChange: "" }));
      active = false; o.onActive?.(false);
      if (target !== o.from) o.onDrop(o.from, target);
    }, 170);
  }
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
  window.addEventListener("pointerdown", otherDown, true); document.addEventListener("visibilitychange", hidden);
  document.addEventListener("touchmove", stopTouch, { passive: false }); document.addEventListener("contextmenu", noMenu);
  if (o.immediate) begin(); else timer = setTimeout(begin, HOLD_MS);
}
