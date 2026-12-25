/**
 * What is left until the next date, on the dial of a stopwatch. The text for assistive technology stands beside it.
 * Contract: "Stopwatch in the countdown" in docs/decisions/0021-applications-and-deadlines.md
 */
import { useEffect, useRef } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import type { DialPart } from '@/lib/deadlines';

const X = 100;
const Y = 128;
const RING = 76;
const at = (turn: number, radius: number) => ({
  x: X + radius * Math.sin(2 * Math.PI * turn), y: Y - radius * Math.cos(2 * Math.PI * turn),
});
const TICKS = Array.from({ length: 12 }, (_, hour) => ({ from: at(hour / 12, 59), to: at(hour / 12, 63) }));

function Dial({ part: { unit, text } }: { part: DialPart }) {
  if (unit === 'word') {
    return <g data-part={unit}><text className="stopwatch-number" x={X} y={Y + 8} fontSize={text.length > 6 ? 21 : 27}>{text}</text></g>;
  }
  const [number, ...name] = text.split(' ');
  return (
    <g data-part={unit}>
      {/* A new number comes in with a short movement. */}
      <text key={number} className="stopwatch-number" x={X} y={Y + 10} fontSize={50}>{number}</text>
      {' '}
      <text className="stopwatch-unit" x={X} y={Y + 32} fontSize={16}>{name.join(' ')}</text>
    </g>
  );
}

/** `ring` is the share of the ring that is full, from 0 to 1. Give it a key for each date, so that it starts again. */
export function Stopwatch({ part, ring }: { part: DialPart; ring: number }) {
  const isStill = useReducedMotion();
  const turn = useMotionValue(isStill ? ring : 0);
  const hasStarted = useRef(false);
  const dash = useTransform(turn, (share) => `${share} 2`);
  const x1 = useTransform(turn, (share) => at(share, 66).x);
  const y1 = useTransform(turn, (share) => at(share, 66).y);
  const x2 = useTransform(turn, (share) => at(share, 86).x);
  const y2 = useTransform(turn, (share) => at(share, 86).y);

  useEffect(() => {
    if (isStill) {
      turn.set(ring);
      return;
    }
    // At first once around and back to its place, later straight there.
    const moving = hasStarted.current
      ? animate(turn, ring, { duration: 0.6 })
      : animate(turn, [0, 1, ring], { duration: 2, ease: 'easeInOut', onComplete: () => { hasStarted.current = true; } });
    return () => moving.stop();
  }, [turn, ring, isStill]);

  return (
    <div className="stopwatch" data-testid="stopwatch" data-ring={ring.toFixed(3)} aria-hidden="true">
      <svg viewBox="0 0 200 226" focusable="false">
        <g className="stopwatch-metal">
          <rect x="93" y="18" width="14" height="22" />
          <rect x="82" y="4" width="36" height="17" rx="5" />
          <rect x="93" y="22" width="14" height="22" rx="4" transform={`rotate(42 ${X} ${Y})`} />
          <circle cx={X} cy={Y} r="94" />
        </g>
        <circle className="stopwatch-case" cx={X} cy={Y} r="87" />
        <circle className="stopwatch-track" cx={X} cy={Y} r={RING} />
        <motion.circle className="stopwatch-ring" cx={X} cy={Y} r={RING} pathLength={1} strokeDasharray={dash} transform={`rotate(-90 ${X} ${Y})`} />
        <circle className="stopwatch-face" cx={X} cy={Y} r="66" />
        {TICKS.map(({ from, to }, hour) => <line key={hour} className="stopwatch-tick" x1={from.x} y1={from.y} x2={to.x} y2={to.y} />)}
        <motion.line className="stopwatch-hand" x1={x1} y1={y1} x2={x2} y2={y2} />
        <Dial part={part} />
      </svg>
    </div>
  );
}
