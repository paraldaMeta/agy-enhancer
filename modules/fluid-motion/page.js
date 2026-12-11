// Spring solver, momentum projection, rubber-band and press hysteresis ported from
// 0DNANCY/agy-claude-style features/apple-fluid.js — MIT, Copyright (c) 2026 0DNANCY.
// Theme colours, glass materials, fonts and accent overrides from that file are intentionally not ported.
globalThis.__ptmodPlus.define('fluid-motion', ctx => {
  const P = 'ptmod-plus-fluid-motion';
  const SKIP = '[data-agy-powertools-root],[data-agy-management-page],[data-agy-ext-root],[contenteditable="true"]';
  const PRESS_SEL = 'button,[role="button"],[role="menuitem"],[role="tab"],[data-testid="conversation-row-sidebar"]';
  const POP_SEL = '[data-radix-popper-content-wrapper] > *,[role="menu"],[role="listbox"]';
  const HYSTERESIS_PX = 10;

  // ── Physics (apple-fluid.js) ─────────────────────────────────────────────
  function projectMomentum(initialVelocity, decelerationRate = 0.998) {
    const v = Number(initialVelocity) || 0;
    const d = Math.max(0.5, Math.min(0.9999, Number(decelerationRate) || 0.998));
    return ((v / 1000) * d) / (1 - d);
  }

  function rubberband(overshoot, dimension, constant = 0.55) {
    const o = Number(overshoot) || 0;
    const dim = Math.max(1, Number(dimension) || 1);
    const c = Math.max(0.05, Number(constant) || 0.55);
    return (o * dim * c) / (dim + c * Math.abs(o));
  }

  class Spring1D {
    constructor({ value = 0, target = value, velocity = 0, dampingRatio = 1.0, response = 0.34 } = {}) {
      this.value = value;
      this.target = target;
      this.velocity = velocity;
      this.dampingRatio = dampingRatio;
      this.response = Math.max(0.08, response);
    }

    step(dtSec) {
      const clampedDt = Math.min(0.05, Math.max(0, Number(dtSec) || 0));
      if (clampedDt <= 0) return this.isSettled();
      const omega = (2 * Math.PI) / this.response;
      const stiffness = omega * omega;
      const damping = 2 * this.dampingRatio * omega;
      const subSteps = clampedDt > 0.012 ? Math.ceil(clampedDt / 0.008) : 1;
      const h = clampedDt / subSteps;
      for (let i = 0; i < subSteps; i++) {
        const accel = -stiffness * (this.value - this.target) - damping * this.velocity;
        this.velocity += accel * h;
        this.value += this.velocity * h;
      }
      if (this.isSettled()) {
        this.value = this.target;
        this.velocity = 0;
        return true;
      }
      return false;
    }

    isSettled(posEps = 0.004, velEps = 0.02) {
      return Math.abs(this.value - this.target) < posEps && Math.abs(this.velocity) < velEps;
    }
  }

  // Samples a spring into evenly spaced keyframe values so WAAPI can play it with linear easing.
  function springCurve(from, to, { dampingRatio = 0.86, response = 0.32, maxMs = 900 } = {}) {
    const span = to - from || 1;
    const s = new Spring1D({ value: 0, target: 1, dampingRatio, response });
    const dt = 1 / 60;
    const out = [from];
    let t = 0;
    while (t < maxMs / 1000) {
      const done = s.step(dt);
      t += dt;
      out.push(from + s.value * span);
      if (done) break;
    }
    return { values: out, duration: Math.max(60, Math.round(t * 1000)) };
  }

  // ── Environment ──────────────────────────────────────────────────────────
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => Boolean(mq && mq.matches);
  const opt = key => {
    const o = ctx.options || {};
    const defaults = { press: true, popover: true, scrollShadow: true, intensity: 1 };
    return o[key] === undefined ? defaults[key] : o[key];
  };
  const intensity = () => Math.max(0.25, Math.min(2, Number(opt('intensity')) || 1));
  const skipped = el => !el || typeof el.closest !== 'function' || Boolean(el.closest(SKIP));

  const running = new Set();
  function play(el, keyframes, options) {
    if (!el || typeof el.animate !== 'function') return null;
    let anim = null;
    try {
      anim = el.animate(keyframes, options);
    } catch {
      return null;
    }
    running.add(anim);
    const done = () => running.delete(anim);
    if (anim.finished && typeof anim.finished.then === 'function') anim.finished.then(done, done);
    return anim;
  }
  ctx.cleanup(() => {
    for (const anim of running) {
      try { anim.cancel(); } catch {}
    }
    running.clear();
  });

  ctx.style(`
.${P}-shadows{position:fixed;left:0;top:0;width:0;height:0;z-index:40;pointer-events:none}
.${P}-shadow{position:fixed;height:14px;pointer-events:none;opacity:0;background:linear-gradient(to bottom,rgba(0,0,0,.2),rgba(0,0,0,0));transition:opacity .18s ease}
.${P}-shadow[hidden]{display:none}
@media (prefers-reduced-motion: reduce){.${P}-shadows{display:none}}
`);

  // ── Press compression with 10px drag-cancel hysteresis ───────────────────
  const pressAnims = new Map();
  let press = null;

  function pressScale() {
    return 1 - 0.032 * intensity();
  }

  function setPressAnim(el, anim) {
    const prev = pressAnims.get(el);
    if (prev && prev !== anim) {
      try { prev.cancel(); } catch {}
    }
    if (anim) pressAnims.set(el, anim);
    else pressAnims.delete(el);
  }

  function pressIn(el) {
    const anim = play(el, [{ transform: 'scale(1)' }, { transform: `scale(${pressScale().toFixed(4)})` }], {
      duration: 90, easing: 'ease-out', fill: 'forwards', composite: 'add'
    });
    setPressAnim(el, anim);
  }

  function pressOut(el) {
    if (reduced()) {
      setPressAnim(el, null);
      return;
    }
    const { values, duration } = springCurve(pressScale(), 1, { dampingRatio: 0.62, response: 0.3 });
    const anim = play(el, values.map(v => ({ transform: `scale(${v.toFixed(4)})` })), {
      duration, easing: 'linear', composite: 'add'
    });
    setPressAnim(el, anim);
    if (anim && anim.finished && typeof anim.finished.then === 'function') {
      anim.finished.then(() => { if (pressAnims.get(el) === anim) pressAnims.delete(el); }, () => {});
    }
  }

  function pressTarget(target) {
    const el = target && typeof target.closest === 'function' ? target.closest(PRESS_SEL) : null;
    if (!el || skipped(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    const r = el.getBoundingClientRect();
    if (r.width > 480 || r.height > 120) return null;
    return el;
  }

  ctx.on(document, 'pointerdown', ev => {
    if (reduced() || !opt('press') || (ev.button !== undefined && ev.button !== 0)) return;
    const el = pressTarget(ev.target);
    if (!el) return;
    if (press && press.el !== el && press.inside) pressOut(press.el);
    press = { el, id: ev.pointerId, inside: true };
    pressIn(el);
  }, true);

  ctx.on(window, 'pointermove', ev => {
    if (!press || (press.id !== undefined && ev.pointerId !== press.id)) return;
    const r = press.el.getBoundingClientRect();
    const inside = ev.clientX >= r.left - HYSTERESIS_PX && ev.clientX <= r.right + HYSTERESIS_PX &&
      ev.clientY >= r.top - HYSTERESIS_PX && ev.clientY <= r.bottom + HYSTERESIS_PX;
    if (inside === press.inside) return;
    press.inside = inside;
    if (inside) pressIn(press.el);
    else pressOut(press.el);
  }, { passive: true });

  const endPress = () => {
    if (!press) return;
    if (press.inside) pressOut(press.el);
    press = null;
  };
  ctx.on(window, 'pointerup', endPress, { passive: true });
  ctx.on(window, 'pointercancel', endPress, { passive: true });
  ctx.cleanup(() => {
    press = null;
    for (const anim of pressAnims.values()) {
      try { anim.cancel(); } catch {}
    }
    pressAnims.clear();
  });

  // ── Origin-anchored popover materialisation ──────────────────────────────
  const animated = new WeakSet();
  const SIDE_ORIGIN = { top: 'bottom center', bottom: 'top center', left: 'right center', right: 'left center' };
  const SIDE_SHIFT = { top: [0, 6], bottom: [0, -6], left: [6, 0], right: [-6, 0] };

  function sideOf(el) {
    return el.getAttribute('data-side') || el.querySelector?.('[data-side]')?.getAttribute('data-side') || 'bottom';
  }

  function originOf(el, side) {
    const wrap = el.closest('[data-radix-popper-content-wrapper]');
    const radix = wrap ? getComputedStyle(wrap).getPropertyValue('--radix-popper-transform-origin').trim() : '';
    return radix || SIDE_ORIGIN[side] || 'top center';
  }

  function materialize(el) {
    if (animated.has(el) || skipped(el) || !el.isConnected) return;
    animated.add(el);
    const k = intensity();
    const side = sideOf(el);
    const origin = originOf(el, side);
    const [sx, sy] = (SIDE_SHIFT[side] || SIDE_SHIFT.bottom).map(v => v * k);
    const from = 1 - 0.06 * k;
    const { values, duration } = springCurve(0, 1, { dampingRatio: 0.82, response: 0.3 });
    const frames = values.map(p => {
      const s = from + (1 - from) * p;
      return { transform: `translate(${(sx * (1 - p)).toFixed(2)}px,${(sy * (1 - p)).toFixed(2)}px) scale(${s.toFixed(4)})`, transformOrigin: origin };
    });
    play(el, frames, { duration, easing: 'linear', composite: 'add' });
    play(el, [{ opacity: 0 }, { opacity: 1 }], { duration: Math.min(180, duration), easing: 'ease-out' });
  }

  function collect(node, out) {
    if (!(node instanceof Element)) return;
    if (node.matches(POP_SEL)) out.add(node);
    if (node.parentElement === document.body || node.matches('[data-radix-popper-content-wrapper],[data-radix-portal]')) {
      node.querySelectorAll(POP_SEL).forEach(n => out.add(n));
    }
  }

  ctx.observe(document.body, records => {
    if (reduced() || !opt('popover')) return;
    const found = new Set();
    for (const r of records) for (const n of r.addedNodes) collect(n, found);
    found.forEach(materialize);
  }, { childList: true, subtree: true });

  // ── Scroll-depth shadows (own overlay nodes, native scrollers untouched) ──
  const layer = ctx.root('shadows');
  layer.classList.add(`${P}-shadows`);
  layer.setAttribute('aria-hidden', 'true');
  const shadows = new Map();
  let rafId = 0;
  const dirty = new Set();
  ctx.cleanup(() => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    shadows.clear();
    dirty.clear();
  });

  function scrollerOf(target) {
    if (target === document || target === document.documentElement || target === document.body) return document.scrollingElement || document.documentElement;
    return target instanceof Element ? target : null;
  }

  function place(scroller, entry) {
    if (!scroller.isConnected) {
      entry.node.remove();
      shadows.delete(scroller);
      return;
    }
    const top = scroller.scrollTop;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = Math.max(1, now - entry.t);
    const v = ((top - entry.top) / dt) * 1000;
    entry.top = top;
    entry.t = now;
    let alpha = rubberband(top, 1, 0.06) * Math.min(1, intensity());
    if (v < 0 && top + projectMomentum(v) <= 0) alpha *= 0.4;
    const r = scroller.getBoundingClientRect();
    const st = entry.node.style;
    entry.node.hidden = alpha < 0.02 || r.width <= 0;
    st.left = `${Math.round(r.left)}px`;
    st.top = `${Math.round(Math.max(0, r.top))}px`;
    st.width = `${Math.round(r.width)}px`;
    st.height = `${Math.round(14 * intensity())}px`;
    st.opacity = alpha.toFixed(3);
  }

  function flush() {
    rafId = 0;
    for (const s of dirty) {
      const entry = shadows.get(s);
      if (entry) place(s, entry);
    }
    dirty.clear();
  }

  function schedule(scroller) {
    dirty.add(scroller);
    if (!rafId) rafId = requestAnimationFrame(flush);
  }

  ctx.on(document, 'scroll', ev => {
    if (reduced() || !opt('scrollShadow')) return;
    const scroller = scrollerOf(ev.target);
    if (!scroller || skipped(scroller) || scroller.clientHeight < 220) return;
    if (!shadows.has(scroller)) {
      if (shadows.size >= 6) {
        const [oldest, entry] = shadows.entries().next().value;
        entry.node.remove();
        shadows.delete(oldest);
      }
      const node = ctx.el('div', { class: `${P}-shadow`, hidden: true });
      layer.append(node);
      shadows.set(scroller, { node, top: scroller.scrollTop, t: 0 });
    }
    schedule(scroller);
  }, { capture: true, passive: true });

  const refreshAll = () => {
    for (const s of shadows.keys()) schedule(s);
  };
  ctx.on(window, 'resize', refreshAll, { passive: true });
  ctx.every(1000, () => {
    if (shadows.size && !document.hidden) refreshAll();
  });
  ctx.onOptions(() => {
    if (!opt('scrollShadow')) for (const { node } of shadows.values()) node.hidden = true;
  });

  if (mq && typeof mq.addEventListener === 'function') {
    ctx.on(mq, 'change', () => {
      if (!reduced()) return;
      press = null;
      for (const anim of running) {
        try { anim.cancel(); } catch {}
      }
      running.clear();
      pressAnims.clear();
      for (const { node } of shadows.values()) node.hidden = true;
    });
  }
});
