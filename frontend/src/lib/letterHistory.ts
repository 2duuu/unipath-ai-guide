/** Which text of a letter came from the AI. Contract: "Writing history" in docs/decisions/0033-motivation-letter.md */
import { sentencesOf } from '@/lib/letterChecks';
import type { HistoryRow } from '@/services/training';

export interface Segment {
  text: string;
  isFromAi: boolean;
}

const same = (text: string) => text.toLowerCase().split(/\s+/).join(' ').trim();

/** The text of a step, with each sentence that is the same as one of an AI draft before it. */
export function segmentsOf(row: HistoryRow, rows: HistoryRow[]): Segment[] {
  if (row.kind === 'ai_draft') return [{ text: row.text, isFromAi: false }];
  const drafts = rows.filter((each) => each.kind === 'ai_draft' && each.section === row.section && each.id < row.id).map((each) => each.text);
  const known = new Set([row.draft ?? '', ...drafts].flatMap(sentencesOf).map(same));
  const segments: Segment[] = [];
  let at = 0;
  for (const sentence of sentencesOf(row.text)) {
    if (!known.has(same(sentence))) continue;
    const start = row.text.indexOf(sentence, at);
    if (start > at) segments.push({ text: row.text.slice(at, start), isFromAi: false });
    segments.push({ text: sentence, isFromAi: true });
    at = start + sentence.length;
  }
  if (at < row.text.length) segments.push({ text: row.text.slice(at), isFromAi: false });
  return segments;
}
