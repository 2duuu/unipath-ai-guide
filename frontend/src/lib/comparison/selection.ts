/**
 * What the student compares, by ID. In memory only, so it survives moving between pages.
 * Contract: "Comparison page" in docs/contracts.md
 */
import type { Copy } from '@/i18n';
import limits from '@/lib/comparisonLimits.json';
import type { PackageTier } from '@/lib/packages';
import { createStore, useStore } from '@/lib/store';

/** How many are compared side by side, by package (docs/decisions/0040-two-packages.md). */
export const COMPARED_AT_ONCE: Record<PackageTier, number> = limits;
/** The most that any package has. */
export const MAX_COMPARED = Math.max(...Object.values(COMPARED_AT_ONCE));

export type Kind = 'programs' | 'universities';

export interface Choice {
  id: number;
  /** Used in announcements. */
  name: string;
  /** Identifies it: the name, and for a program also its university. */
  label: string;
}

interface State {
  /** What is compared. */
  selected: Choice[];
  /** Chosen with a higher limit, and kept for when it is back. */
  hidden: Choice[];
  /** How many can be compared. */
  max: number;
  /** The choice that did not fit, while the student decides. A new object for each try. */
  waiting: { choice: Choice } | null;
  /** The latest change, as a function of the copy so that it follows the interface language. */
  status: ((copy: Copy) => string) | null;
}

const EMPTY: State = { selected: [], hidden: [], max: limits.free, waiting: null, status: null };

function createSelection(kind: Kind) {
  const store = createStore<State>(EMPTY);
  /** Everything chosen, in order. */
  const chosen = () => [...store.get().selected, ...store.get().hidden];
  const announce = (all: Choice[], status: State['status']) => {
    const { max } = store.get();
    store.set({ selected: all.slice(0, max), hidden: all.slice(max), max, waiting: null, status });
  };

  const add = (choice: Choice) => {
    const { selected, max } = store.get();
    if (selected.some(({ id }) => id === choice.id)) return;
    if (selected.length >= max) {
      store.set({ ...store.get(), waiting: { choice } });
      return;
    }
    const count = selected.length + 1;
    announce([...selected, choice], (copy) => copy.comparison.status[kind].added(choice.name, count, max));
  };

  const remove = (id: number) => {
    const { selected, max } = store.get();
    const removed = selected.find((choice) => choice.id === id);
    if (!removed) return;
    const left = chosen().filter((choice) => choice.id !== id);
    const count = Math.min(left.length, max);
    announce(left, (copy) => copy.comparison.status[kind].removed(removed.name, count, max));
  };

  /** Put a choice in the place of another one. */
  const swap = (id: number, choice: Choice) => {
    const { selected } = store.get();
    const before = selected.find((other) => other.id === id);
    if (!before || selected.some((other) => other.id === choice.id)) return;
    announce(chosen().filter((other) => other.id !== choice.id).map((other) => (other.id === id ? choice : other)),
      (copy) => copy.comparison.status[kind].replaced(before.name, choice.name));
  };

  /** Drop what is no longer available, and say so. */
  const keepOnly = (ids: number[]) => {
    const all = chosen();
    const dropped = all.filter(({ id }) => !ids.includes(id)).map(({ label }) => label).join('; ');
    announce(all.filter(({ id }) => ids.includes(id)),
      dropped ? (copy) => copy.comparison.dropped(dropped) : null);
  };

  const setMax = (max: number) => {
    if (max === store.get().max) return;
    const all = chosen();
    store.set({ ...store.get(), selected: all.slice(0, max), hidden: all.slice(max), max, waiting: null });
  };

  return {
    kind, store, add, remove, swap, keepOnly, setMax,
    /** Close the message about the limit. */
    keep: () => store.set({ ...store.get(), waiting: null }),
    /** Forget messages from another page. */
    quiet: () => store.set({ ...store.get(), waiting: null, status: null }),
    clear: () => store.set({ ...EMPTY, max: store.get().max }),
  };
}

export type Selection = ReturnType<typeof createSelection>;

export const programSelection = createSelection('programs');
export const universitySelection = createSelection('universities');

export const useSelection = (selection: Selection): State => useStore(selection.store);
