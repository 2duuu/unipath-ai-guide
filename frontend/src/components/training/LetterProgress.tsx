/**
 * A sheet that comes further out of its envelope with every section, or part of a request. A decoration; the text beside it says the same.
 * Contract: "Progress" in docs/decisions/0033-motivation-letter.md, and 0034
 */
import { useId } from 'react';

const LINES = [84, 96, 76, 92, 58];
const STEP = 15;

export function LetterProgress({ written }: { written: boolean[] }) {
  const clip = useId();
  const count = written.filter(Boolean).length;
  const hidden = ((written.length - count) / written.length) * LINES.length;
  return (
    <div className="letter-progress" data-testid="letter-progress" data-written={count} data-total={written.length} aria-hidden="true">
      <svg viewBox="0 0 200 172" focusable="false">
        <path className="letter-back" d="M30 98l70-50 70 50v62a8 8 0 0 1-8 8H38a8 8 0 0 1-8-8z" />
        <clipPath id={clip}><path d="M30 0h140v160H30z" /></clipPath>
        <g clipPath={`url(#${clip})`}>
          <g className="letter-sheet" style={{ transform: `translateY(${hidden * STEP}px)` }}>
            <rect x="44" y="6" width="112" height="124" rx="4" />
            {LINES.map((width, index) => (
              <path key={width} className={written[Math.floor((index * written.length) / LINES.length)] ? 'letter-line written' : 'letter-line'} d={`M54 ${22 + index * STEP}h${width}`} pathLength="1" />
            ))}
          </g>
        </g>
        <path className="letter-front" d="M30 98l70 46 70-46v62a8 8 0 0 1-8 8H38a8 8 0 0 1-8-8z" />
      </svg>
    </div>
  );
}
