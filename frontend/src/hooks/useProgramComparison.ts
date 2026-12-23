/**
 * Which programs the student compares, by program ID. Kept in memory only.
 * Contract: docs/contracts.md
 */
import { useState } from 'react';
import type { Copy } from '@/i18n';
import type { ComparisonData } from '@/types/quiz';

export const MAX_COMPARED = 3;

/** The latest change, as a function of the copy so that it follows the interface language. */
type Status = (copy: Copy) => string;

export function useProgramComparison(initial?: { data: ComparisonData | null; selected: number[] }) {
  const [data, setData] = useState<ComparisonData | null>(initial?.data ?? null);
  const [selected, setSelected] = useState<number[]>(initial?.selected ?? []);
  /** The program that did not fit, while the student decides what to do. A new object for each try. */
  const [waiting, setWaiting] = useState<{ id: number } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);

  const find = (id: number) => data?.programs.find((program) => program.program_id === id);
  const nameOf = (id: number) => find(id)?.program_name ?? '';
  const announce = (next: Status) => setStatus(() => next);

  const add = (id: number) => {
    if (selected.includes(id) || !find(id)) return;
    if (selected.length >= MAX_COMPARED) {
      setWaiting({ id });
      return;
    }
    const count = selected.length + 1;
    setSelected([...selected, id]);
    announce((copy) => copy.comparison.status.added(nameOf(id), count, MAX_COMPARED));
  };

  const remove = (id: number) => {
    if (!selected.includes(id)) return;
    const count = selected.length - 1;
    setSelected(selected.filter((other) => other !== id));
    setWaiting(null);
    announce((copy) => copy.comparison.status.removed(nameOf(id), count, MAX_COMPARED));
  };

  /** Put the waiting program in the place of another one. */
  const replace = (id: number) => {
    if (waiting === null) return;
    setSelected(selected.map((other) => (other === id ? waiting.id : other)));
    setWaiting(null);
    announce((copy) => copy.comparison.status.replaced(nameOf(id), nameOf(waiting.id)));
  };

  /** Use new results. Selected programs that are no longer in them are dropped. */
  const update = (next: ComparisonData) => {
    const isListed = (id: number) => next.programs.some((program) => program.program_id === id);
    const dropped = selected.filter((id) => !isListed(id)).map(nameOf);
    setData(next);
    setSelected(selected.filter(isListed));
    setWaiting(null);
    if (dropped.length) announce((copy) => copy.comparison.status.dropped(dropped.join('; ')));
    else setStatus(null);
  };

  const clear = () => {
    setData(null);
    setSelected([]);
    setWaiting(null);
    setStatus(null);
  };

  return {
    data, selected, waiting, status, find, add, remove, replace, update, clear,
    keep: () => setWaiting(null),
  };
}

export type ProgramComparisonState = ReturnType<typeof useProgramComparison>;
