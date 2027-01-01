/**
 * The picture of "How does our AI work?": an even graph on a sphere, drawn on a canvas, which the five steps light up.
 * It is only a picture: the faculties and the scores in it are invented.
 */
type Point = [number, number, number];

interface Dot {
  at: Point;
  /** One of the twelve corners of the icosahedron, which stand for faculties. */
  isCorner: boolean;
  /** Its place among the three best matches, from 0, or -1. */
  rank: number;
  x: number;
  y: number;
  /** From -1, far away, to 1, near. */
  depth: number;
  light: number;
  /** How much a corner stands out, from 0 to 1. */
  found: number;
}
interface Edge { from: Dot; to: Dot; isBest: boolean }
export interface Words { faculty: string; score: string }

const TAU = Math.PI * 2;
const GOLD = "#f5b90f";
const BLUE = "#1f7fe0";
const DEEP = "#1261b0";
const SCORES = [86, 81, 77];
/** Interests, grades, skills, budget and city, on a grid of 24. */
const ICONS = [
  "M12 20C2 14 3 5 8 5c2 0 4 2 4 3 0-1 2-3 4-3 5 0 6 9-4 15z",
  "M12 7c-2-2-5-3-9-3v14c4 0 7 1 9 3 2-2 5-3 9-3V4c-4 0-7 1-9 3zM12 7v14",
  "M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.3L12 17l-5.6 3.2 1.2-6.3L3 9.6l6.3-.8z",
  "M17 7a7 7 0 1 0 0 10M4 10.5h9M4 13.5h9",
  "M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 0 1 14 0zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
];
/** The directions of the five icons around the sphere. */
const AROUND = ICONS.map((_, index) => {
  const angle = -Math.PI / 2 + (index * TAU) / 5;
  return [Math.cos(angle), Math.sin(angle)];
});
/** How big the sphere is in each step. */
const RADIUS = [142, 142, 150, 161, 139];

const normal = (point: number[]) => {
  const length = Math.hypot(...point);
  return point.map((each) => each / length) as Point;
};
const limited = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => 1 - (1 - limited(value)) ** 3;

/** An icosahedron whose faces are divided four times along each side, with its points moved out to the sphere. */
function buildGraph() {
  const PARTS = 4;
  const golden = (1 + Math.sqrt(5)) / 2;
  const corners = [
    [-1, golden, 0], [1, golden, 0], [-1, -golden, 0], [1, -golden, 0], [0, -1, golden], [0, 1, golden],
    [0, -1, -golden], [0, 1, -golden], [golden, 0, -1], [golden, 0, 1], [-golden, 0, -1], [-golden, 0, 1],
  ].map(normal);
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const middle = (face: number[]) => [0, 1, 2].map((axis) => face.reduce((sum, corner) => sum + corners[corner][axis], 0) / 3);
  const offHeight = (face: number[]) => Math.abs(middle(face)[1] - 0.25);
  // The three best matches are the corners of the face that is best seen from the front.
  const best = faces.reduce((chosen, face) => (offHeight(face) < offHeight(chosen) ? face : chosen));

  const dots = new Map<string, Dot>();
  const edges = new Map<string, Edge>();
  const dotAt = (at: Point, corner: number) => {
    const key = at.map((each) => (each + 0).toFixed(4).replace("-0.0000", "0.0000")).join();
    const dot = dots.get(key) ?? { at, isCorner: false, rank: -1, x: 0, y: 0, depth: 0, light: 0, found: 0 };
    if (corner >= 0) dot.isCorner = true;
    if (best.includes(corner)) dot.rank = 0;
    dots.set(key, dot);
    return { key, dot };
  };
  for (const face of faces) {
    const grid = new Map<string, ReturnType<typeof dotAt>>();
    const each = (visit: (i: number, j: number, rest: number) => void) => {
      for (let i = 0; i <= PARTS; i++) for (let j = 0; j <= PARTS - i; j++) visit(i, j, PARTS - i - j);
    };
    each((i, j, rest) => {
      const at = normal([0, 1, 2].map((axis) => corners[face[0]][axis] * i + corners[face[1]][axis] * j + corners[face[2]][axis] * rest));
      grid.set(`${i},${j}`, dotAt(at, i === PARTS ? face[0] : j === PARTS ? face[1] : rest === PARTS ? face[2] : -1));
    });
    const join = (one: string, other: string, isOuter: boolean) => {
      const [from, to] = [grid.get(one)!, grid.get(other)!];
      const key = [from.key, to.key].sort().join("|");
      const edge = edges.get(key) ?? { from: from.dot, to: to.dot, isBest: false };
      if (isOuter && face === best) edge.isBest = true;
      edges.set(key, edge);
    };
    each((i, j, rest) => {
      if (rest > 0) {
        join(`${i},${j}`, `${i + 1},${j}`, j === 0);
        join(`${i},${j}`, `${i},${j + 1}`, i === 0);
      }
      if (i > 0) join(`${i},${j}`, `${i - 1},${j + 1}`, rest === 0);
    });
  }
  const all = [...dots.values()];
  const top = all.filter(({ rank }) => rank >= 0).sort((a, b) => b.at[1] - a.at[1]);
  top.forEach((dot, index) => { dot.rank = index; });
  const [x, , z] = middle(best);
  return { dots: all, edges: [...edges.values()], top, facing: Math.atan2(x, z) };
}

/** Draws on this canvas until `stop`. Draws nothing in a browser that cannot. */
export function startSphere(canvas: HTMLCanvasElement, isStill: boolean, firstStep: number, firstWords: Words) {
  const c = typeof Path2D === "undefined" || typeof ResizeObserver === "undefined" ? null : canvas.getContext("2d");
  if (!c) return { show: () => {}, stop: () => {} };

  const { dots, edges, top, facing } = buildGraph();
  const icons = ICONS.map((path) => new Path2D(path));
  let step = firstStep;
  let words = firstWords;
  /** How much of each step is in the picture, because one fades into the next. */
  let mix: number[] = ICONS.map((_, index) => (index === step ? 1 : 0));
  let radius = RADIUS[step];
  let centre = 0.5;
  let angle = 0;
  let began = 0;
  let last = 0;
  let frame = 0;
  // The size in units of the drawing, pixels for each unit, and how much smaller than the drawing it is shown.
  let width = 520;
  let height = 520;
  let pixels = 1;
  let scale = 1;

  const circle = (x: number, y: number, r: number) => {
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  };
  const font = (weight: number, size: number, isDisplay = false) => {
    c.font = `${weight} ${size}px ${isDisplay ? '"Plus Jakarta Sans"' : "Inter"}, sans-serif`;
  };
  const shadow = (color: string, blur: number, down: number) => {
    c.shadowColor = color;
    c.shadowBlur = blur * pixels;
    c.shadowOffsetY = down * pixels;
  };
  const noShadow = () => shadow("transparent", 0, 0);

  const draw = (time: number) => {
    const passed = limited((time - last) / 50) * 50 || 16;
    last = time;
    const since = isStill ? 1e5 : time - began;
    const near = isStill ? 1 : 1 - Math.exp(-passed / 420);
    mix = mix.map((part, index) => part + ((index === step ? 1 : 0) - part) * near);
    const [asking, analysing, comparing, scoring, advising] = mix;
    radius += (RADIUS[step] - radius) * near;
    centre += ((step === 4 ? 0.405 : 0.5) - centre) * near;
    const cx = width / 2;
    const cy = centre * height;
    const r = radius * Math.min(1.1, height / 400);

    // It turns slowly. At the end it stops with the best matches in front.
    if (step === 4) {
      let turn = (Math.sin(isStill ? 0 : time / 3400) * 0.12 - facing - angle) % TAU;
      if (turn > Math.PI) turn -= TAU;
      if (turn < -Math.PI) turn += TAU;
      angle += turn * (isStill ? 1 : 1 - Math.exp(-passed / 650));
    } else if (!isStill) angle += passed * 0.00022;

    c.setTransform(pixels, 0, 0, pixels, 0, 0);
    c.globalAlpha = 1;
    c.clearRect(0, 0, width, height);
    const halo = c.createRadialGradient(cx, cy, r * 0.6, cx, cy, Math.max(r * 1.12, Math.min(r * 1.65, cy, height - cy)));
    halo.addColorStop(0, "#2b8eef40");
    halo.addColorStop(1, "#2b8eef00");
    c.fillStyle = halo;
    c.fillRect(0, 0, width, height);
    const ball = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.05, cx, cy, r);
    ball.addColorStop(0, "#ffffff");
    ball.addColorStop(0.65, "#e6f2fe");
    ball.addColorStop(1, "#bcdcfb");
    c.fillStyle = ball;
    c.globalAlpha = 0.9;
    circle(cx, cy, r);

    // Where each point is now, and how much the step lights it.
    const tilt = 0.24;
    const wave = ((since % 3000) / 3000) * 3.6;
    const scan = -1.2 + ((since % 4800) / 4800) * 2.7;
    for (const dot of dots) {
      const [px, py, pz] = dot.at;
      const x = px * Math.cos(angle) + pz * Math.sin(angle);
      const z = -px * Math.sin(angle) + pz * Math.cos(angle);
      const y = -(py * Math.cos(tilt) - z * Math.sin(tilt));
      dot.x = cx + x * r;
      dot.y = cy + y * r;
      dot.depth = py * Math.sin(tilt) + z * Math.cos(tilt);
      let light = 0;
      if (asking > 0.01 || analysing > 0.01) {
        for (const [ax, ay] of AROUND) {
          const away = Math.acos(Math.max(-1, Math.min(1, x * ax + y * ay)));
          light += asking * 0.8 * Math.exp(-(away ** 2) / 0.06) * (0.6 + 0.4 * Math.sin(time / 380));
          light += analysing * Math.exp(-((away - wave) ** 2) / 0.05);
        }
      }
      if (comparing > 0.01) light += comparing * Math.exp(-((y - scan) ** 2) / 0.012);
      dot.light = isStill && step !== 0 ? 0 : Math.min(1, light);
      const isFound = dot.isCorner && (step === 2 ? y < scan || since > 4800 : step > 2);
      dot.found += ((isFound ? 1 : 0) - dot.found) * near;
    }

    // The far side first.
    const calm = 1 - 0.55 * scoring;
    c.lineCap = "round";
    for (const isFront of [false, true]) {
      for (const { from, to, isBest } of edges) {
        const depth = (from.depth + to.depth) / 2;
        if (depth > 0 !== isFront) continue;
        const light = (from.light + to.light) / 2;
        const closeness = (depth + 1) / 2;
        c.strokeStyle = light > 0.35 ? BLUE : "#4a9bee";
        c.lineWidth = 0.8 + 1.1 * light + 0.3 * closeness;
        c.globalAlpha = Math.min(1, isFront ? (0.22 + 0.34 * closeness + 0.5 * light) * calm : (0.07 + 0.1 * light) * 0.9 * calm);
        c.beginPath();
        c.moveTo(from.x, from.y);
        c.lineTo(to.x, to.y);
        c.stroke();
        if (isBest && isFront && advising > 0.01) {
          c.strokeStyle = GOLD;
          c.lineWidth = 3;
          c.globalAlpha = advising;
          c.stroke();
        }
      }
      for (const dot of dots) {
        if (dot.depth > 0 !== isFront) continue;
        const closeness = (dot.depth + 1) / 2;
        c.globalAlpha = (isFront ? 0.45 + 0.5 * closeness : 0.16 + 0.2 * dot.light) * calm;
        c.fillStyle = dot.light > 0.3 ? DEEP : BLUE;
        circle(dot.x, dot.y, 1.3 + 1.2 * closeness + 2 * dot.light * closeness);
        if (isFront && dot.found > 0.02 && (dot.rank < 0 || advising < 0.5)) {
          c.globalAlpha = dot.found * closeness * calm;
          c.fillStyle = "#fff";
          circle(dot.x, dot.y, 8 * dot.found);
          c.fillStyle = BLUE;
          circle(dot.x, dot.y, 5.5 * dot.found);
        }
      }
    }

    // The answers, evenly around the sphere.
    const around = Math.max(asking, analysing * 0.85);
    if (around > 0.02) {
      const far = r + Math.min(58, height / 2 - r - 24);
      AROUND.forEach(([ax, ay], index) => {
        const grown = step === 0 ? ease((since - 150 - index * 260) / 500) : 1;
        const [x, y] = [cx + ax * far, cy + ay * far];
        const [edgeX, edgeY] = [cx + ax * r, cy + ay * r];
        const alpha = around * grown;
        c.globalAlpha = alpha * 0.8;
        c.strokeStyle = BLUE;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(edgeX, edgeY);
        c.stroke();
        if (!isStill) {
          const on = (time / 1100 + index * 0.2) % 1;
          c.globalAlpha = alpha * Math.sin(on * Math.PI);
          c.fillStyle = DEEP;
          circle(x + (edgeX - x) * on, y + (edgeY - y) * on, 3);
        }
        c.globalAlpha = Math.min(1, alpha * 1.2);
        shadow("#1261b045", 12, 4);
        c.fillStyle = "#fff";
        circle(x, y, 22 * (0.7 + 0.3 * grown));
        noShadow();
        c.save();
        c.translate(x - 12.6, y - 12.6);
        c.scale(1.05, 1.05);
        c.strokeStyle = DEEP;
        c.lineWidth = 2;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.globalAlpha = alpha;
        c.stroke(icons[index]);
        c.restore();
      });
    }

    // The score, with a ring around the sphere.
    c.textAlign = "center";
    if (scoring > 0.02) {
      const grown = isStill || step !== 3 ? 1 : ease((since - 300) / 2600);
      const ring = (part: number, color: string) => {
        c.strokeStyle = color;
        c.beginPath();
        c.arc(cx, cy, r + 17, -TAU / 4, -TAU / 4 + TAU * part);
        c.stroke();
      };
      const veil = c.createRadialGradient(cx, cy, 0, cx, cy, r * 0.8);
      veil.addColorStop(0, "#ffffff");
      veil.addColorStop(0.6, "#ffffffd0");
      veil.addColorStop(1, "#ffffff00");
      c.globalAlpha = scoring;
      c.fillStyle = veil;
      circle(cx, cy, r * 0.8);
      c.lineWidth = 7;
      ring(1, "#cfe3f7");
      ring((SCORES[0] / 100) * grown, BLUE);
      c.textBaseline = "alphabetic";
      c.fillStyle = "#1d2530";
      font(700, 84, true);
      c.fillText(String(Math.round(SCORES[0] * grown)), cx, cy + 22);
      font(500, Math.max(17, 12 / scale));
      c.fillStyle = "#3d4b5b";
      c.fillText(words.score, cx, cy + 50);
    }

    // The three best matches.
    if (advising > 0.02) {
      c.textBaseline = "middle";
      const cardWidth = 148;
      const cardHeight = Math.min(78, height * 0.165);
      top.forEach((dot, index) => {
        c.globalAlpha = advising;
        c.fillStyle = "#fff";
        circle(dot.x, dot.y, 15);
        c.fillStyle = GOLD;
        circle(dot.x, dot.y, 12);
        font(700, 14, true);
        c.fillStyle = "#3b2c00";
        c.fillText(String(index + 1), dot.x, dot.y + 0.5);

        const shown = advising * ease((since - 500 - index * 220) / 600);
        const x = cx - cardWidth * 1.5 - 12 + index * (cardWidth + 12);
        const y = height - cardHeight - 18 + (1 - shown) * 14;
        c.globalAlpha = shown;
        shadow("#1261b04d", 18, 8);
        c.fillStyle = "#fff";
        c.beginPath();
        c.roundRect(x, y, cardWidth, cardHeight, 14);
        c.fill();
        noShadow();
        c.fillStyle = "#4d5967";
        font(500, Math.max(15, 11.5 / scale));
        c.fillText(`${words.faculty} ${"ABC"[index]}`, x + cardWidth / 2, y + cardHeight * 0.31);
        c.fillStyle = index ? DEEP : "#8a6400";
        font(700, 29, true);
        c.fillText(String(SCORES[index]), x + cardWidth / 2, y + cardHeight * 0.69);
      });
    }
    c.globalAlpha = 1;
  };

  const loop = (time: number) => {
    draw(time);
    frame = requestAnimationFrame(loop);
  };
  const resize = new ResizeObserver(() => {
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    canvas.width = Math.round(box.width * Math.min(2, window.devicePixelRatio || 1));
    canvas.height = Math.round((canvas.width * box.height) / box.width);
    scale = Math.min(box.width / 520, box.height / 400);
    width = box.width / scale;
    height = box.height / scale;
    pixels = canvas.width / width;
    if (!frame) draw(last);
  });
  resize.observe(canvas);
  // It rests while it is off the screen.
  const visible = isStill || !("IntersectionObserver" in window) ? null : new IntersectionObserver((entries) => {
    const isVisible = entries[entries.length - 1].isIntersecting;
    if (isVisible && !frame) {
      last = performance.now();
      began = Math.max(began, last - 100);
      frame = requestAnimationFrame(loop);
    } else if (!isVisible) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  });
  visible?.observe(canvas);
  let isStopped = false;
  if (!visible) void document.fonts?.ready.then(() => { if (!isStopped) draw(last); });

  return {
    show(nextStep: number, nextWords: Words) {
      words = nextWords;
      if (nextStep !== step) {
        step = nextStep;
        began = performance.now();
      }
      if (!frame) draw(last);
    },
    stop() {
      isStopped = true;
      resize.disconnect();
      visible?.disconnect();
      cancelAnimationFrame(frame);
    },
  };
}
