import {useState, useEffect, useRef, useCallback} from "react";
import "./App.css";

// ─── Constants ───────────────────────────────────────────────────────────────
const PUCK_R = 22;
const FRICTION = 0.991; // velocity multiplier per frame (air hockey glide)
const HISTORY = 6; // frames of drag history for throw velocity

const RED = "#CC0000";
const GREEN = "#00CC00";

// ─── Collision utilities (ported directly from your detectCollision.js) ──────

function topWallCollision(ball) {
  return ball.position[0] - ball.size < 0;
}
function bottomWallCollision(ball) {
  return ball.position[0] + ball.size > window.innerHeight;
}
function leftWallCollision(ball) {
  return ball.position[1] - ball.size < 0;
}
function rightWallCollision(ball) {
  return ball.position[1] + ball.size > window.innerWidth;
}

function ballCollision(a, b) {
  if (a === b) return false;
  const dy = b.position[0] - a.position[0];
  const dx = b.position[1] - a.position[1];
  const dist = Math.sqrt(dx * dx + dy * dy);
  return dist < a.size + b.size;
}

function evaluateCollision(a, b) {
  const dy = b.position[0] - a.position[0];
  const dx = b.position[1] - a.position[1];
  const dist = Math.sqrt(dx * dx + dy * dy) || 1;
  const direction = [dy / dist, dx / dist];
  const speed =
    (a.velocity[0] - b.velocity[0]) * direction[0] +
    (a.velocity[1] - b.velocity[1]) * direction[1];
  return {direction, speed};
}

// ─── Initial puck state ───────────────────────────────────────────────────────
function makePuck(y, x, color) {
  return {
    position: [y, x], // [top, left] — matches your redux ball shape
    velocity: [0, 0],
    size: PUCK_R,
    color,
  };
}

function initialPucks() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  return [
    makePuck(H * 0.22, W * 0.25, RED),
    makePuck(H * 0.3, W * 0.42, RED),
    makePuck(H * 0.18, W * 0.6, RED),
    makePuck(H * 0.28, W * 0.75, RED),
    makePuck(H * 0.2, W * 0.88, RED),
    makePuck(H * 0.78, W * 0.25, GREEN),
    makePuck(H * 0.7, W * 0.42, GREEN),
    makePuck(H * 0.82, W * 0.6, GREEN),
    makePuck(H * 0.72, W * 0.75, GREEN),
    makePuck(H * 0.8, W * 0.88, GREEN),
  ];
}

// ─── App ─────────────────────────────────────────────────────────────────────
export default function App() {
  const [pucks, setPucks] = useState(initialPucks);

  // Drag state lives in a ref — we don't want it to trigger re-renders
  // shape: { index, history: [{y, x, t}] }
  const dragRef = useRef(null);

  // ── Physics loop ────────────────────────────────────────────────────────────
  const step = useCallback(() => {
    setPucks(prev => {
      // Deep-clone so we can mutate freely this frame
      let next = prev.map(p => ({
        ...p,
        position: [...p.position],
        velocity: [...p.velocity],
      }));

      const isColliding = next.map(() => false);
      const dragging = dragRef.current;

      next.forEach((ball, i) => {
        // Dragged puck: physics frozen, handled by pointer events
        if (dragging && dragging.index === i) return;

        // ── Wall collisions ──
        if (topWallCollision(ball)) {
          ball.velocity[0] = Math.abs(ball.velocity[0]);
          ball.position[0] = ball.size; // push back inside
        }
        if (bottomWallCollision(ball)) {
          ball.velocity[0] = -Math.abs(ball.velocity[0]);
          ball.position[0] = window.innerHeight - ball.size;
        }
        if (leftWallCollision(ball)) {
          ball.velocity[1] = Math.abs(ball.velocity[1]);
          ball.position[1] = ball.size;
        }
        if (rightWallCollision(ball)) {
          ball.velocity[1] = -Math.abs(ball.velocity[1]);
          ball.position[1] = window.innerWidth - ball.size;
        }

        // ── Ball-ball collisions ──
        const j = next.findIndex(
          (other, idx) => idx !== i && ballCollision(ball, other),
        );
        if (j > -1) {
          const other = next[j];
          const eval_ = evaluateCollision(ball, other);
          const impulse = (2 * eval_.speed) / (ball.size + other.size);
          if (eval_.speed >= 0 && !isColliding[i]) {
            ball.velocity[0] -= eval_.direction[0] * impulse * other.size;
            ball.velocity[1] -= eval_.direction[1] * impulse * other.size;
          }
          if (eval_.speed >= 0 && !isColliding[j]) {
            other.velocity[0] += eval_.direction[0] * impulse * ball.size;
            other.velocity[1] += eval_.direction[1] * impulse * ball.size;
          }
          isColliding[i] = true;
          isColliding[j] = true;
        }

        // ── Friction + advance ──
        ball.velocity[0] *= FRICTION;
        ball.velocity[1] *= FRICTION;
        ball.position[0] += ball.velocity[0];
        ball.position[1] += ball.velocity[1];
      });

      return next;
    });
  }, []); // no deps — reads pucks via setPucks(prev => ...)

  useEffect(() => {
    const id = setInterval(step, 10);
    return () => clearInterval(id);
  }, [step]);

  // ── Pointer: find puck under cursor ─────────────────────────────────────────
  function puckAt(clientY, clientX) {
    // pucks state may be stale here; we get fresh copy via ref trick below
    return null; // placeholder — see onPointerDown
  }

  // We need a ref to current pucks for hit-testing in event handlers
  const pucksRef = useRef(pucks);
  useEffect(() => {
    pucksRef.current = pucks;
  }, [pucks]);

  const onPointerDown = useCallback(e => {
    const x = e.clientX,
      y = e.clientY;
    const current = pucksRef.current;
    let best = -1,
      bestD = Infinity;
    current.forEach((p, i) => {
      const dy = p.position[0] - y;
      const dx = p.position[1] - x;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < p.size * 2.5 && d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best === -1) return;
    dragRef.current = {index: best, history: [{y, x, t: performance.now()}]};
    // Freeze puck velocity
    setPucks(prev =>
      prev.map((p, i) => (i === best ? {...p, velocity: [0, 0]} : p)),
    );
    e.preventDefault();
  }, []);

  const onPointerMove = useCallback(e => {
    if (!dragRef.current) return;
    const x = e.clientX,
      y = e.clientY;
    const {index, history} = dragRef.current;
    history.push({y, x, t: performance.now()});
    if (history.length > HISTORY) history.shift();
    // Move puck to pointer
    setPucks(prev =>
      prev.map((p, i) => (i === index ? {...p, position: [y, x]} : p)),
    );
    e.preventDefault();
  }, []);

  const onPointerUp = useCallback(e => {
    if (!dragRef.current) return;
    const {index, history} = dragRef.current;
    dragRef.current = null;
    // Compute throw velocity from drag history
    if (history.length >= 2) {
      const newest = history[history.length - 1];
      const oldest = history[0];
      const dt = (newest.t - oldest.t) / 1000;
      if (dt > 0) {
        const vy = (newest.y - oldest.y) / dt / 60;
        const vx = (newest.x - oldest.x) / dt / 60;
        setPucks(prev =>
          prev.map((p, i) => (i === index ? {...p, velocity: [vy, vx]} : p)),
        );
        return;
      }
    }
    setPucks(prev =>
      prev.map((p, i) => (i === index ? {...p, velocity: [0, 0]} : p)),
    );
  }, []);

  // Touch shim
  const onTouchStart = useCallback(
    e => {
      onPointerDown({
        clientX: e.touches[0].clientX,
        clientY: e.touches[0].clientY,
        preventDefault: () => e.preventDefault(),
      });
    },
    [onPointerDown],
  );
  const onTouchMove = useCallback(
    e => {
      onPointerMove({
        clientX: e.touches[0].clientX,
        clientY: e.touches[0].clientY,
        preventDefault: () => e.preventDefault(),
      });
    },
    [onPointerMove],
  );
  const onTouchEnd = useCallback(
    e => {
      onPointerUp({});
    },
    [onPointerUp],
  );

  return (
    <div
      className="board"
      onMouseDown={onPointerDown}
      onMouseMove={onPointerMove}
      onMouseUp={onPointerUp}
      onMouseLeave={onPointerUp}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <svg width="100%" height="100%">
        {pucks.map((p, i) => (
          <circle
            key={i}
            cx={p.position[1]}
            cy={p.position[0]}
            r={p.size}
            fill={p.color}
          />
        ))}
      </svg>
    </div>
  );
}
