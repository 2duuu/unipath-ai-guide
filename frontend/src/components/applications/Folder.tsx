/**
 * The documents of an application as sheets in a folder: the ready ones are filled and ticked. A decoration; the text stands beside it.
 * Contract: "A folder" in docs/decisions/0024-document-checklist.md
 */
import { sheetsOf } from '@/lib/documents';

const LEFT = 26;
const WIDTH = 188;
const SHEET = 52;

export function Folder({ ready, total }: { ready: number; total: number }) {
  const { sheets, filled } = sheetsOf(ready, total);
  const isFull = total > 0 && ready === total;
  const step = sheets > 1 ? (WIDTH - SHEET) / (sheets - 1) : 0;
  const first = sheets > 1 ? LEFT : LEFT + (WIDTH - SHEET) / 2;
  return (
    <div className="folder" data-testid="document-folder" data-ready={ready} data-total={total} data-filled={filled} aria-hidden="true">
      <svg viewBox="0 0 240 176" focusable="false">
        <path className="folder-back" d="M10 48a10 10 0 0 1 10-10h58l16 16h126a10 10 0 0 1 10 10v92a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10z" />
        {Array.from({ length: sheets }, (_, index) => (
          <g key={index} transform={`translate(${first + index * step} 0)`}>
            <g className={`folder-sheet${index < filled ? ' filled' : ''}`} style={{ animationDelay: `${index * 0.12}s` }}>
              <rect x="1" y="14" width={SHEET - 2} height="110" rx="5" />
              {/* The part that the next sheet does not cover. */}
              {index < filled && <path d="M8 32l5 5 9-11" />}
            </g>
          </g>
        ))}
        <path className="folder-front" d="M4 84a9 9 0 0 1 9-10h214a9 9 0 0 1 9 10l-7 78a10 10 0 0 1-10 9H21a10 10 0 0 1-10-9z" />
        {isFull ? (
          <g className="folder-seal">
            <circle cx="120" cy="122" r="27" />
            <path d="M107 122l9 10 18-20" />
          </g>
        ) : <rect className="folder-label" x="84" y="112" width="72" height="18" rx="5" />}
      </svg>
    </div>
  );
}
