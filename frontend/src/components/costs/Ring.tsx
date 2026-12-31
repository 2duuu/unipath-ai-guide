/** The costs as a ring. It says nothing that the text beside it does not say, so a screen reader skips it. */
import type { ReactNode } from 'react';
import { COST_COLORS, drawnSlice, ringOf } from '@/lib/costRing';
import type { SplitGroup } from '@/lib/costSplit';

export function Ring({ groups, isSmall = false, children }: { groups: Pick<SplitGroup, 'id' | 'share'>[]; isSmall?: boolean; children?: ReactNode }) {
  const slices = ringOf(groups);
  if (!slices.length) return null;
  return (
    <div className={`cost-ring${isSmall ? ' small' : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {slices.map((slice) => {
          const { start, end } = drawnSlice(slice, isSmall ? 0.014 : 0.007);
          return (
            <circle
              key={slice.id} cx="50" cy="50" r="41" pathLength="1" stroke={COST_COLORS[slice.id]}
              // Here and not as attributes, so that a change can be seen moving.
              style={{ strokeDasharray: `${end - start} ${1 - end + start}`, strokeDashoffset: -start }}
            />
          );
        })}
      </svg>
      {children && <div className="cost-ring-middle">{children}</div>}
    </div>
  );
}
