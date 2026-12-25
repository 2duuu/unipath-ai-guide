/**
 * The way to the next date: a graduation cap goes up a hill to a flag. A decoration, because the text beside it says the same.
 * Contract: "Path in the countdown" in docs/decisions/0021-applications-and-deadlines.md
 */
import { useEffect, useId } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { GraduationCap } from 'lucide-react';
import { useCopy } from '@/i18n';
import { PATH_MARKS } from '@/lib/deadlines';

const WIDTH = 480;
const HEIGHT = 240;
/** The hill at a place of the way, from 0 to 1, and a little beyond. */
const xAt = (place: number) => 50 + 336 * place;
const yAt = (place: number) => 196 - 62 * place - 42 * place * place - 6 * Math.sin(5 * Math.PI * place);
const FLAG = 1.07;

const line = (from: number, to: number) =>
  Array.from({ length: 61 }, (_, step) => from + ((to - from) * step) / 60)
    .map((place, index) => `${index ? 'L' : 'M'}${xAt(place).toFixed(1)} ${yAt(place).toFixed(1)}`).join(' ');
const WAY = line(0, FLAG);
/** It begins flat, so that it grows out of the card. */
const HILL = `M-90 ${HEIGHT} Q-10 208 ${xAt(0)} ${yAt(0)} ${line(0, 1.32).replace('M', 'L')} V${HEIGHT} Z`;
const MARKS = PATH_MARKS.slice(0, -1).map((mark, index, { length }) => ({ mark, at: index / length }));

/** `progress` is the place of the cap, from 0 to 1. Give it a key for each date, so that the way starts again. */
export function DeadlinePath({ progress }: { progress: number }) {
  const { days } = useCopy().applications.left;
  const clip = useId();
  const isStill = useReducedMotion();
  const place = useMotionValue(isStill ? progress : 0);
  const x = useTransform(place, xAt);
  const y = useTransform(place, (at) => yAt(at) - 22);

  useEffect(() => {
    if (isStill) {
      place.set(progress);
      return;
    }
    const moving = animate(place, progress, { duration: 2.2, ease: 'easeInOut' });
    return () => moving.stop();
  }, [place, progress, isStill]);

  return (
    <div className="deadline-path" data-testid="deadline-path" data-progress={progress.toFixed(3)} aria-hidden="true">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} focusable="false">
        <clipPath id={clip}><motion.rect x="0" y="0" width={x} height={HEIGHT} /></clipPath>
        <circle className="deadline-sun" cx={xAt(FLAG)} cy={yAt(FLAG) - 30} r="62" />
        <path className="deadline-hills far" d="M-60 240 Q60 90 160 136 T310 110 T500 60 V240 Z" />
        <path className="deadline-hills near" d="M-20 240 Q100 140 200 170 T380 130 T500 116 V240 Z" />
        <path className="deadline-ground" d={HILL} />
        <path className="deadline-way" d={WAY} />
        {MARKS.map(({ mark, at }) => (
          <g key={mark} className="deadline-mark">
            <circle cx={xAt(at)} cy={yAt(at)} r="6" />
            <text x={xAt(at)} y={yAt(at) + 26} textAnchor="middle">{days(mark)}</text>
          </g>
        ))}
        {/* What the cap has passed, in yellow. */}
        <g clipPath={`url(#${clip})`}>
          <path className="deadline-way done" d={WAY} />
          {MARKS.map(({ mark, at }) => <circle key={mark} className="deadline-passed" cx={xAt(at)} cy={yAt(at)} r="7.5" />)}
        </g>
        <g transform={`translate(${xAt(FLAG)} ${yAt(FLAG)})`}>
          <path className="deadline-pole" d="M0 0 V-62" />
          <path className="deadline-flag" d="M1 -62 Q14 -70 26 -62 T48 -62 V-36 Q38 -28 26 -36 T1 -36 Z" />
        </g>
        <motion.g style={{ x, y }}>
          <circle className="deadline-ring" r="17" />
          <circle className="deadline-cap" r="17" />
          <GraduationCap x={-11} y={-11} width={22} height={22} />
        </motion.g>
      </svg>
    </div>
  );
}
