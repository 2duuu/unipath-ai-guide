/**
 * A sheet of paper that fills up as the sections are written. A decoration; the text beside it says the same.
 * Contract: "Picture" in docs/decisions/0028-cv-and-letter-training.md
 */
import { Check } from 'lucide-react';

/** Where the five sections are on the sheet. */
const BLOCKS = [48, 70, 92, 114, 136];

/** `written`: which of the five sections are. */
export function CvSheet({ written }: { written: boolean[] }) {
  const count = written.filter(Boolean).length;
  const last = written.lastIndexOf(true);
  return (
    <div className="sheet" data-testid="training-sheet" data-written={count} data-total={written.length} aria-hidden="true">
      <svg viewBox="0 0 200 176" focusable="false">
        <path className="sheet-paper" d="M42 10h92l24 24v132a6 6 0 0 1-6 6H42a6 6 0 0 1-6-6V16a6 6 0 0 1 6-6z" />
        <path className="sheet-corner" d="M134 10v18a6 6 0 0 0 6 6h18z" />
        <path className="sheet-title" d="M50 28h52" />
        {BLOCKS.map((y, index) => (
          <g key={y} className={written[index] ? 'sheet-block written' : 'sheet-block'} style={{ animationDelay: `${index * 0.2}s` }}>
            <rect x="50" y={y - 7} width="14" height="14" rx="3" />
            {written[index] && <Check x="51" y={y - 6} width="12" height="12" strokeWidth={4} />}
            <path className="sheet-line" d={`M72 ${y - 3}h${[66, 58, 70, 44, 54][index]}`} pathLength="1" />
            <path className="sheet-line thin" d={`M72 ${y + 5}h${[46, 64, 38, 60, 40][index]}`} pathLength="1" />
          </g>
        ))}
        <g transform={`translate(${last < 0 ? 128 : 150} ${last < 0 ? 40 : BLOCKS[last]})`}>
          <g className="sheet-pencil">
            <path className="sheet-pencil-body" d="M6 -14l26 -26 10 10 -26 26z" />
            <path className="sheet-pencil-tip" d="M6 -14l10 10 -16 6z" />
            <path className="sheet-pencil-end" d="M32 -40l5 -5a4 4 0 0 1 5.6 0l4.4 4.4a4 4 0 0 1 0 5.6l-5 5z" />
          </g>
        </g>
      </svg>
    </div>
  );
}

/** The pictures of the letters. One that is still coming is grey. */
export function LetterSheet({ kind, isSoon }: { isSoon: boolean; kind: 'motivation_letter' | 'recommendation_letter' }) {
  return (
    <div className={isSoon ? 'sheet soon' : 'sheet'} data-testid="training-sheet" aria-hidden="true">
      <svg viewBox="0 0 200 176" focusable="false">
        {kind === 'motivation_letter' ? (
          <>
            <path className="sheet-back" d="M34 74l66-48 66 48v84a8 8 0 0 1-8 8H42a8 8 0 0 1-8-8z" />
            <path className="sheet-paper" d="M52 34h96v96H52z" />
            <path className="sheet-title" d="M64 50h40M64 66h72M64 82h62M64 98h70" />
            <path className="sheet-front" d="M34 76l66 48 66-48v82a8 8 0 0 1-8 8H42a8 8 0 0 1-8-8z" />
          </>
        ) : (
          <>
            <path className="sheet-paper" d="M36 16h128v118H36z" />
            <path className="sheet-title" d="M52 36h56M52 54h96M52 72h84M52 90h92" />
            <path className="sheet-ribbon" d="M122 128l-10 38 18-10 18 10-10-38z" />
            <circle className="sheet-seal" cx="130" cy="120" r="21" />
            <path className="sheet-star" d="M130 108l3.7 7.6 8.3 1.200-6 5.900 1.400 8.300-7.400-3.900-7.400 3.900 1.400-8.300-6-5.900 8.300-1.200z" />
          </>
        )}
      </svg>
    </div>
  );
}
