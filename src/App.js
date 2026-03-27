import {useEffect, useRef} from "react";
import Matter from "matter-js";
import "./App.css";

const {Engine, Render, Runner, World, Bodies, Body, Events} = Matter;

const RED = "#CC0000";
const GREEN = "#00CC00";
const BOARD = "#f5f0eb";
const WALL = "#c8b89a";
const PUCK_R = 22;

// How many recent pointer samples to average for throw velocity
const HISTORY_LEN = 5;

export default function App() {
  const mountRef = useRef(null);

  useEffect(() => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const T = 40;

    /* ── Engine ── */
    const engine = Engine.create({gravity: {x: 0, y: 0}});
    const world = engine.world;

    /* ── Renderer ── */
    const render = Render.create({
      element: mountRef.current,
      engine,
      options: {
        width: W,
        height: H,
        wireframes: false,
        background: BOARD,
        pixelRatio: 1,
      },
    });
    Render.run(render);
    const runner = Runner.create();
    Runner.run(runner, engine);

    /* ── Walls ── */
    const wallStyle = {
      isStatic: true,
      friction: 0,
      restitution: 1,
      render: {fillStyle: WALL},
    };
    World.add(world, [
      Bodies.rectangle(W / 2, -T / 2, W + T * 2, T, wallStyle),
      Bodies.rectangle(W / 2, H + T / 2, W + T * 2, T, wallStyle),
      Bodies.rectangle(-T / 2, H / 2, T, H + T * 2, wallStyle),
      Bodies.rectangle(W + T / 2, H / 2, T, H + T * 2, wallStyle),
    ]);

    /* ── Pucks ── */
    const makePuck = (x, y, color) =>
      Bodies.circle(x, y, PUCK_R, {
        restitution: 0.95,
        friction: 0,
        frictionAir: 0.013,
        frictionStatic: 0,
        render: {fillStyle: color},
        label: "puck",
      });

    const pucks = [
      makePuck(W * 0.2, H * 0.22, RED),
      makePuck(W * 0.38, H * 0.3, RED),
      makePuck(W * 0.55, H * 0.18, RED),
      makePuck(W * 0.7, H * 0.28, RED),
      makePuck(W * 0.85, H * 0.2, RED),
      makePuck(W * 0.2, H * 0.78, GREEN),
      makePuck(W * 0.38, H * 0.7, GREEN),
      makePuck(W * 0.55, H * 0.82, GREEN),
      makePuck(W * 0.7, H * 0.72, GREEN),
      makePuck(W * 0.85, H * 0.8, GREEN),
    ];
    World.add(world, pucks);

    /* ── Drag state (one slot per pointer/touch) ── */
    // Map from pointerId (or 'mouse') → { puck, history: [{x,y,t}] }
    const drags = new Map();

    function findPuck(x, y) {
      const HIT = PUCK_R * 2;
      let best = null,
        bestD = Infinity;
      for (const p of pucks) {
        const dx = p.position.x - x;
        const dy = p.position.y - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < HIT && d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    }

    function startDrag(id, x, y) {
      const puck = findPuck(x, y);
      if (!puck) return;
      // Freeze physics on this puck while dragging
      Body.setStatic(puck, true);
      drags.set(id, {
        puck,
        history: [{x, y, t: performance.now()}],
      });
    }

    function moveDrag(id, x, y) {
      const drag = drags.get(id);
      if (!drag) return;
      // Move puck exactly to finger
      Body.setPosition(drag.puck, {x, y});
      // Record history, keep only last N samples
      drag.history.push({x, y, t: performance.now()});
      if (drag.history.length > HISTORY_LEN) drag.history.shift();
    }

    function endDrag(id) {
      const drag = drags.get(id);
      if (!drag) return;
      drags.delete(id);

      const {puck, history} = drag;

      // Re-enable physics
      Body.setStatic(puck, false);

      // Compute throw velocity from recent history
      if (history.length >= 2) {
        const newest = history[history.length - 1];
        const oldest = history[0];
        const dt = (newest.t - oldest.t) / 1000; // seconds
        if (dt > 0) {
          const vx = (newest.x - oldest.x) / dt;
          const vy = (newest.y - oldest.y) / dt;
          // Scale down to Matter units (pixels/tick at 60fps ≈ px/s / 60)
          Body.setVelocity(puck, {x: vx / 60, y: vy / 60});
        } else {
          Body.setVelocity(puck, {x: 0, y: 0});
        }
      } else {
        Body.setVelocity(puck, {x: 0, y: 0});
      }
    }

    /* ── Mouse events ── */
    const canvas = render.canvas;

    function onMouseDown(e) {
      startDrag("mouse", e.clientX, e.clientY);
    }
    function onMouseMove(e) {
      moveDrag("mouse", e.clientX, e.clientY);
    }
    function onMouseUp() {
      endDrag("mouse");
    }

    /* ── Touch events (multi-touch: each finger is independent) ── */
    function onTouchStart(e) {
      for (const t of e.changedTouches) {
        startDrag(t.identifier, t.clientX, t.clientY);
      }
    }
    function onTouchMove(e) {
      for (const t of e.changedTouches) {
        moveDrag(t.identifier, t.clientX, t.clientY);
      }
    }
    function onTouchEnd(e) {
      for (const t of e.changedTouches) {
        endDrag(t.identifier);
      }
    }

    canvas.addEventListener("mousedown", onMouseDown);
    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseup", onMouseUp);
    canvas.addEventListener("mouseleave", onMouseUp);
    canvas.addEventListener("touchstart", onTouchStart, {passive: true});
    canvas.addEventListener("touchmove", onTouchMove, {passive: true});
    canvas.addEventListener("touchend", onTouchEnd);
    canvas.addEventListener("touchcancel", onTouchEnd);

    /* ── Safety net ── */
    Events.on(engine, "afterUpdate", () => {
      for (const p of pucks) {
        if (p.isStatic) continue; // being dragged
        const {x, y} = p.position;
        if (x < -200 || x > W + 200 || y < -200 || y > H + 200) {
          Body.setPosition(p, {x: W / 2, y: H / 2});
          Body.setVelocity(p, {x: 0, y: 0});
        }
      }
    });

    /* ── Resize ── */
    function onResize() {
      render.canvas.width = window.innerWidth;
      render.canvas.height = window.innerHeight;
      render.options.width = window.innerWidth;
      render.options.height = window.innerHeight;
    }
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("mousedown", onMouseDown);
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseup", onMouseUp);
      canvas.removeEventListener("mouseleave", onMouseUp);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchend", onTouchEnd);
      canvas.removeEventListener("touchcancel", onTouchEnd);
      Render.stop(render);
      Runner.stop(runner);
      Engine.clear(engine);
      render.canvas.remove();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      style={{position: "fixed", inset: 0, overflow: "hidden"}}
    />
  );
}
