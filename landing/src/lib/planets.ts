import { gsap } from "./gsap";
import { reducedMotion } from "./glyphs";

/** One Space drawn as a planet: its chats are lights on the surface, its files are moons. */
export type PlanetSpec = { name: string; tint: string; files: string[]; chats: string[] };

type Vec = [number, number, number]; // x right, y down, z towards the viewer
type Planet = PlanetSpec & {
  dots: { p: Vec; land: boolean }[];
  lights: Vec[];
  yaw: number;
  pitch: number;
  /** Where it is drawn, as fractions of the canvas, and its radius as a fraction of the shorter side. */
  at: { x: number; y: number; r: number };
};

const GOLD = "#fbe6b4";
const SPIN = 0.1; // radians a second when nobody is dragging
const ORBIT = 0.09;
const MAX_PITCH = 0.9;
const CLICK_SLOP = 6; // px a pointer may move and still count as a click

const wide = { main: { x: 0.5, y: 0.5, r: 0.27 }, side: [{ x: 0.1, y: 0.2, r: 0.06 }, { x: 0.9, y: 0.82, r: 0.075 }] };
const narrow = { main: { x: 0.5, y: 0.5, r: 0.27 }, side: [{ x: 0.12, y: 0.09, r: 0.055 }, { x: 0.86, y: 0.82, r: 0.06 }] };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Evenly spread points on a unit sphere; a few overlapping waves decide which are "land". */
function sphere(count: number, seed: number) {
  const golden = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const p: Vec = [Math.cos(i * golden) * r, y, Math.sin(i * golden) * r];
    const n = Math.sin(p[0] * 3.1 + seed) + Math.sin(p[1] * 4.3 + seed * 2.1) + Math.sin(p[2] * 3.7 + seed * 0.7 + p[0] * 2);
    return { p, land: n > 0.1 };
  });
}

/** Spin about the vertical axis, then tilt. Raising yaw moves the front to the right, raising pitch moves it down. */
function turn([x, y, z]: Vec, yaw: number, pitch: number): Vec {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = x * cy + z * sy;
  const z1 = z * cy - x * sy;
  return [x1, y * cp + z1 * sp, z1 * cp - y * sp];
}

const lightAt = (i: number, n: number): Vec => {
  const lon = (i / n) * Math.PI * 2 * 0.62 - 0.35;
  const lat = i % 2 ? 0.42 : -0.32;
  return [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
};
const moonAt = (i: number, n: number, t: number): Vec => {
  const a = (i / n) * Math.PI * 2 + 0.5 + t * ORBIT;
  // The orbit is tipped towards the viewer, so moons pass above and below the planet rather than across it.
  return turn([Math.cos(a) * 1.6, 0, Math.sin(a) * 1.6], 0, 0.42);
};

export type PlanetScene = {
  show: (space: number, chat: number | null) => void;
  spin: (radians: number) => void;
  destroy: () => void;
};

/**
 * Draws the planets on a canvas and handles dragging and clicking. Dragging turns the big planet and
 * its moons under the hand; a touch may only turn it sideways, so vertical swipes still scroll the page.
 */
export function createPlanets(
  canvas: HTMLCanvasElement,
  specs: PlanetSpec[],
  on: { space: (i: number) => void; chat: (i: number) => void },
): PlanetScene {
  const ctx = canvas.getContext("2d")!;
  const rm = reducedMotion();
  let w = 0, h = 0, time = 0, dirty = true, visible = false;
  let active = 0;
  let chat: number | null = null;
  let beam = { k: 1 };
  let drag: { id: number; x: number; y: number; moved: number; touch: boolean } | null = null;
  let vel = 0;

  const slots = () => (w < 560 ? narrow : wide);
  const slotOf = (i: number) => (i === active ? slots().main : slots().side[specs.map((_, n) => n).filter((n) => n !== active).indexOf(i)]);
  const planets: Planet[] = specs.map((s, i) => ({
    ...s,
    dots: sphere(1300, i * 1.9 + 0.6),
    lights: s.chats.map((_, c) => lightAt(c, s.chats.length)),
    yaw: 0,
    pitch: 0.12,
    at: { ...wide.main },
  }));
  const stars = Array.from({ length: 70 }, (_, i) => ({ x: (i * 0.6180339) % 1, y: (i * 0.4142135 + 0.13) % 1, a: 0.12 + ((i * 7) % 10) / 34 }));

  const tween = (target: object, vars: gsap.TweenVars) =>
    gsap.to(target, { ...vars, duration: rm ? 0 : (vars.duration ?? 0.9), overwrite: "auto", onUpdate: () => void (dirty = true) });

  function place(p: Planet) {
    const r = p.at.r * Math.min(w, h * 1.1);
    return { cx: p.at.x * w, cy: p.at.y * h, r };
  }

  function dot(x: number, y: number, r: number) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** An arc from the chat's light out to one moon, bowed away from the planet; the part behind it is hidden. */
  function drawBeam(from: Vec, to: Vec, cx: number, cy: number, r: number, i: number) {
    const mid: Vec = [from[0] + to[0], from[1] + to[1], from[2] + to[2] + 0.4];
    const len = Math.hypot(...mid) || 1;
    const c = mid.map((v) => (v / len) * 1.75) as Vec;
    const at = (t: number) => from.map((v, a) => (1 - t) ** 2 * v + 2 * t * (1 - t) * c[a] + t * t * to[a]) as Vec;
    const hidden = (p: Vec) => p[2] < 0 && Math.hypot(p[0], p[1]) < 1;
    const steps = 36;
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 1.4;
    let prev = at(0);
    for (let s = 1; s <= steps * beam.k; s++) {
      const next = at(s / steps);
      if (!hidden(next)) {
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.moveTo(cx + prev[0] * r, cy + prev[1] * r);
        ctx.lineTo(cx + next[0] * r, cy + next[1] * r);
        ctx.stroke();
      }
      prev = next;
    }
    if (rm || beam.k < 1) return;
    const pulse = at((time * 0.45 + i * 0.3) % 1);
    if (hidden(pulse)) return;
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#fff";
    dot(cx + pulse[0] * r, cy + pulse[1] * r, 2.4);
  }

  function drawPlanet(p: Planet, i: number) {
    const big = i === active;
    const { cx, cy, r } = place(p);
    const moons = p.files.map((_, m) => turn(moonAt(m, p.files.length, time), p.yaw * 0.6, p.pitch));
    const lit = big && chat !== null;
    const drawMoon = (v: Vec) => {
      const size = clamp(r * 0.055, 1.6, 8) * (1 + v[2] * 0.14);
      const x = cx + v[0] * r, y = cy + v[1] * r;
      ctx.globalAlpha = big ? (v[2] < 0 ? 0.6 : 1) : 0.5;
      ctx.fillStyle = lit ? GOLD : p.tint;
      dot(x, y, size);
    };

    // Names go on last, over everything, so the planet never cuts one in half.
    const nameMoon = (v: Vec, m: number) => {
      const size = clamp(r * 0.055, 1.6, 8) * (1 + v[2] * 0.14);
      const x = cx + v[0] * r, y = cy + v[1] * r;
      const label = p.files[m];
      ctx.font = `${w < 560 ? 10.5 : 12}px "IBM Plex Mono", monospace`;
      const tw = ctx.measureText(label).width;
      const beside = Math.abs(v[0]) > 1.05;
      const tx = beside ? (v[0] < 0 ? x - tw - size - 7 : x + size + 7) : x - tw / 2;
      const ty = beside ? y + 4 : y + (v[1] < 0 ? -size - 8 : size + 16);
      const left = clamp(tx, 6, w - tw - 6);
      // A name pushed back inside the edge would land on its own moon: drop it below instead.
      const top = beside && Math.abs(left - tx) > 1 ? y + size + 16 : ty;
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = "#090b0e";
      ctx.fillRect(left - 4, top - 11, tw + 8, 15);
      ctx.globalAlpha = 1;
      ctx.fillStyle = lit ? "#ecedf0" : "#b9bac1";
      ctx.fillText(label, left, top);
    };

    // Orbit ring, behind then in front, so the planet sits inside it.
    const ring = (front: boolean) => {
      ctx.strokeStyle = p.tint;
      ctx.lineWidth = 1;
      ctx.globalAlpha = big ? 0.22 : 0.16;
      ctx.beginPath();
      let last: Vec | null = null;
      let pen = false;
      for (let s = 0; s <= 72; s++) {
        const a = (s / 72) * Math.PI * 2;
        const v = turn(turn([Math.cos(a) * 1.6, 0, Math.sin(a) * 1.6], 0, 0.42), p.yaw * 0.6, p.pitch);
        // Sort whole segments, not points: the one that crosses from back to front must land in one half, or the ring gaps there.
        const mine = last !== null && last[2] + v[2] >= 0 === front;
        if (last && mine) {
          if (!pen) ctx.moveTo(cx + last[0] * r, cy + last[1] * r);
          ctx.lineTo(cx + v[0] * r, cy + v[1] * r);
        }
        pen = mine;
        last = v;
      }
      ctx.stroke();
    };

    ring(false);
    moons.forEach((v) => v[2] < 0 && drawMoon(v));

    // Body: an opaque disc hides what is behind, then the dots that face us.
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#10141a";
    dot(cx, cy, r);
    ctx.fillStyle = p.tint;
    const step = big ? 1 : 5;
    for (let d = 0; d < p.dots.length; d += step) {
      const v = turn(p.dots[d].p, p.yaw, p.pitch);
      if (v[2] <= 0.02) continue;
      const sun = clamp(0.5 - v[0] * 0.42 - v[1] * 0.42 + v[2] * 0.4, 0.2, 1);
      ctx.globalAlpha = sun * (p.dots[d].land ? 1 : 0.42);
      const s = Math.max(0.9, r * (p.dots[d].land ? 0.017 : 0.01)) * (0.55 + v[2] * 0.6);
      ctx.fillRect(cx + v[0] * r - s / 2, cy + v[1] * r - s / 2, s, s);
    }

    const lights = p.lights.map((l) => turn(l, p.yaw, p.pitch));
    lights.forEach((v, c) => {
      if (v[2] < 0.04) return;
      const x = cx + v[0] * r, y = cy + v[1] * r;
      const picked = big && c === chat;
      const s = clamp(r * 0.028, 1.4, 4.6);
      ctx.fillStyle = GOLD;
      ctx.globalAlpha = 0.16;
      dot(x, y, s * (picked ? 4.4 : 2.8));
      ctx.globalAlpha = 1;
      dot(x, y, picked ? s * 1.35 : s);
      if (picked) {
        ctx.strokeStyle = GOLD;
        ctx.lineWidth = 1.2;
        ctx.globalAlpha = rm ? 0.8 : 0.9 - ((time * 0.6) % 1) * 0.9;
        ctx.beginPath();
        ctx.arc(x, y, s * (rm ? 3.4 : 2 + ((time * 0.6) % 1) * 4), 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    ring(true);
    if (big && chat !== null) moons.forEach((v, m) => drawBeam(lights[chat!].map((q) => q * 1.02) as Vec, v, cx, cy, r, m));
    moons.forEach((v) => v[2] >= 0 && drawMoon(v));
    if (big) moons.forEach(nameMoon);

    if (!big) {
      ctx.font = `12px "IBM Plex Mono", monospace`;
      ctx.textAlign = "center";
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#ecedf0";
      const x = clamp(cx, 46, w - 46);
      const y = cy + r * 1.75 + 14;
      ctx.fillText(p.name, x, y);
      if (chat !== null) {
        ctx.fillStyle = "#a3a4ac";
        ctx.font = `10.5px "IBM Plex Mono", monospace`;
        ctx.fillText("not searched", x, y + 15);
      }
      ctx.textAlign = "left";
    }
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#ecedf0";
    for (const s of stars) {
      ctx.globalAlpha = s.a;
      ctx.fillRect(s.x * w, s.y * h, 1.4, 1.4);
    }
    planets.forEach((p, i) => i !== active && drawPlanet(p, i));
    drawPlanet(planets[active], active);
    ctx.globalAlpha = 1;
  }

  const frame = (_: number, deltaMs: number) => {
    if (!visible || !w) return;
    const dt = Math.min(deltaMs, 50) / 1000;
    if (!rm) {
      time += dt;
      planets.forEach((p, i) => {
        if (i !== active) p.yaw += SPIN * dt;
        else if (!drag) {
          // A flick carries on and settles; with a chat picked the planet holds still.
          p.yaw += (vel + (chat === null ? SPIN : 0)) * dt;
          vel *= Math.exp(-2.6 * dt);
        }
      });
    } else if (!dirty) return;
    dirty = false;
    draw();
  };

  const resize = new ResizeObserver(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    planets.forEach((p, i) => {
      gsap.killTweensOf(p.at);
      Object.assign(p.at, slotOf(i));
    });
    dirty = true;
  });
  resize.observe(canvas);
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    dirty = true;
  });
  seen.observe(canvas);
  document.fonts?.ready.then(() => void (dirty = true));

  /** What a click at this point would pick. */
  function hit(x: number, y: number): { chat: number } | { space: number } | null {
    const p = planets[active];
    const { cx, cy, r } = place(p);
    let best = 20;
    let found: { chat: number } | null = null;
    p.lights.forEach((l, c) => {
      const v = turn(l, p.yaw, p.pitch);
      const d = Math.hypot(cx + v[0] * r - x, cy + v[1] * r - y);
      if (v[2] > 0.04 && d < best) {
        best = d;
        found = { chat: c };
      }
    });
    if (found) return found;
    const space = planets.findIndex((q, i) => {
      const o = place(q);
      return i !== active && Math.hypot(o.cx - x, o.cy - y) < Math.max(o.r * 1.7, 28);
    });
    return space < 0 ? null : { space };
  }
  const local = (e: PointerEvent) => {
    const b = canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType === "touch" };
    vel = 0;
    gsap.killTweensOf(planets[active], "yaw,pitch");
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = "grabbing";
  };
  const move = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) {
      if (!drag) canvas.style.cursor = hit(...local(e)) ? "pointer" : "grab";
      return;
    }
    const p = planets[active];
    const { r } = place(p);
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.moved += Math.hypot(dx, dy);
    // Pixels over radius: the surface keeps up with the hand.
    p.yaw += dx / r;
    if (!drag.touch) p.pitch = clamp(p.pitch + dy / r, -MAX_PITCH, MAX_PITCH);
    vel = vel * 0.6 + (dx / r) * 60 * 0.4;
    dirty = true;
  };
  const up = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const click = drag.moved < CLICK_SLOP && e.type === "pointerup";
    drag = null;
    // A flick coasts about a third of a turn at most, and not at all while a chat is picked, so its light stays in view.
    vel = chat === null ? clamp(vel, -6, 6) : 0;
    canvas.style.cursor = "grab";
    if (!click) return;
    vel = 0;
    const h = hit(...local(e));
    if (h && "chat" in h) on.chat(h.chat);
    else if (h) on.space(h.space);
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  gsap.ticker.add(frame);

  return {
    show(space, nextChat) {
      const moved = space !== active;
      active = space;
      chat = nextChat;
      vel = 0;
      if (moved) planets.forEach((p, i) => tween(p.at, { ...slotOf(i), ease: "power3.inOut" }));
      if (chat !== null) {
        // Bring the chat's light round to the front, the short way.
        const p = planets[active];
        const [x, y, z] = p.lights[chat];
        const want = -Math.atan2(x, z) - 0.25;
        const yaw = want + Math.round((p.yaw - want) / (Math.PI * 2)) * Math.PI * 2;
        tween(p, { yaw, pitch: clamp(0.12 - Math.asin(y) * 0.4, -MAX_PITCH, MAX_PITCH), ease: "power3.out" });
        gsap.killTweensOf(beam);
        beam = { k: rm ? 1 : 0 };
        if (!rm) gsap.to(beam, { k: 1, duration: 0.8, delay: 0.55, ease: "power2.out" });
      }
      dirty = true;
    },
    spin(radians) {
      vel = 0;
      const p = planets[active];
      tween(p, { yaw: p.yaw + radians, duration: 0.6, ease: "power2.out" });
      dirty = true;
    },
    destroy() {
      gsap.ticker.remove(frame);
      gsap.killTweensOf([beam, ...planets, ...planets.map((p) => p.at)]);
      resize.disconnect();
      seen.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    },
  };
}
