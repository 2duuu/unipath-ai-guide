/**
 * What the student compares, by ID. In memory only, so it survives moving between pages.
 * Contract: "Comparison page" in docs/contracts.md
 */
import type { Copy } from '@/i18n';
import { createStore, useStore } from '@/lib/store';

export const MAX_COMPARED = 3;

export type Kind = 'programs' | 'universities';

export interface Choice {
  id: number;
  /** Used in announcements. */
  name: string;
  /** Identifies it: the name, and for a program also its university. */
  label: string;
}

interface State {
  selected: Choice[];
  /** The choice that did not fit, while the student decides. A new object for each try. */
  waiting: { choice: Choice } | null;
  /** The latest change, as a function of the copy so that it follows the interface language. */
  status: ((copy: Copy) => string) | null;
}

const EMPTY: State = { selected: [], waiting: null, status: null };

function createSelection(kind: Kind) {
  const store = createStore<State>(EMPTY);
  const announce = (selected: Choice[], status: State['status']) =>
    store.set({ selected, waiting: null, status });

  const add = (choice: Choice) => {
    const { selected } = store.get();
    if (selected.some(({ id }) => id === choice.id)) return;
    if (selected.length >= MAX_COMPARED) {
      store.set({ ...store.get(), waiting: { choice } });
      return;
    }
    const count = selected.length + 1;
    announce([...selected, choice], (copy) => copy.comparison.status[kind].added(choice.name, count, MAX_COMPARED));
  };

  const remove = (id: number) => {
    const { selected } = store.get();
    const removed = selected.find((choice) => choice.id === id);
    if (!removed) return;
    const count = selected.length - 1;
    announce(selected.filter((choice) => choice.id !== id),
      (copy) => copy.comparison.status[kind].removed(removed.name, count, MAX_COMPARED));
  };

  /** Put a choice in the place of another one. */
  const swap = (id: number, choice: Choice) => {
    const { selected } = store.get();
    const before = selected.find((other) => other.id === id);
    if (!before || selected.some((other) => other.id === choice.id)) return;
    announce(selected.map((other) => (other.id === id ? choice : other)),
      (copy) => copy.comparison.status[kind].replaced(before.name, choice.name));
  };

  /** Drop what is no longer available, and say so. */
  const keepOnly = (ids: number[]) => {
    const { selected } = store.get();
    const dropped = selected.filter(({ id }) => !ids.includes(id)).map(({ label }) => label).join('; ');
    announce(selected.filter(({ id }) => ids.includes(id)),
      dropped ? (copy) => copy.comparison.dropped(dropped) : null);
  };

  return {
    kind, store, add, remove, swap, keepOnly,
    /** Close the message about the limit. */
    keep: () => store.set({ ...store.get(), waiting: null }),
    /** Forget messages from another page. */
    quiet: () => store.set({ ...store.get(), waiting: null, status: null }),
    clear: () => store.set(EMPTY),
  };
}

export type Selection = ReturnType<typeof createSelection>;

export const programSelection = createSelection('programs');
export const universitySelection = createSelection('universities');

export const useSelection = (selection: Selection): State => useStore(selection.store);
