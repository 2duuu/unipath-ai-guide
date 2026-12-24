/**
 * The comparison from the latest full quiz, which stays after the quiz: in this tab
 * (sessionStorage) and, for signed-in students, in their account. It never holds the answers.
 * Contract: "Results that stay" in docs/contracts.md
 */
import { programSelection } from '@/lib/comparison/selection';
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import { deleteLatestResults, loadLatestResults, saveLatestResults } from '@/services/savedQuizzes';
import type { ComparisonData } from '@/types/quiz';

const TAB_KEY = 'comparisonResults';

export interface KeptComparison {
  comparison: ComparisonData;
  /** Signed by the server; downloads send it back. */
  snapshot: string;
  /** The account that has these results, or null if they are only in this tab. */
  account: number | null;
  savedAt: string | null;
}

interface State {
  kept: KeptComparison | null;
  /** The account is asked for results and there are none to show yet. */
  loading: boolean;
  deleting: boolean;
  failed: 'load' | 'save' | 'delete' | null;
}

function readTab(): KeptComparison | null {
  try {
    const content = sessionStorage.getItem(TAB_KEY);
    if (content === null) return null;
    const kept = JSON.parse(content);
    if (Array.isArray(kept?.comparison?.programs) && typeof kept.snapshot === 'string') {
      return {
        comparison: kept.comparison,
        snapshot: kept.snapshot,
        account: typeof kept.account === 'number' ? kept.account : null,
        savedAt: typeof kept.savedAt === 'string' ? kept.savedAt : null,
      };
    }
  } catch {
    // Unreadable, so it is removed below.
  }
  writeTab(null);
  return null;
}

function writeTab(kept: KeptComparison | null) {
  try {
    if (kept) sessionStorage.setItem(TAB_KEY, JSON.stringify(kept));
    else sessionStorage.removeItem(TAB_KEY);
  } catch {
    // Without storage the results last until the page is closed or reloaded.
  }
}

const idle = { loading: false, deleting: false, failed: null } as const;
const store = createStore<State>({ kept: readTab(), ...idle });
/** The signed-in account. */
let account: number | null = null;
/** Changes when someone signs in or out, so that late answers for the person before are ignored. */
let session = 0;
/** Requests that change the account's copy run one after the other. */
let queue: Promise<unknown> = Promise.resolve();

const update = (change: Partial<State>) => store.set({ ...store.get(), ...change });

function keep(kept: KeptComparison | null) {
  writeTab(kept);
  update({ kept, ...idle });
  programSelection.keepOnly((kept?.comparison.programs ?? []).map((program) => program.program_id));
}

const inOrder = <T>(task: () => Promise<T>): Promise<T> => {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
};

/** Save the results in this tab to the account, unless newer ones have replaced them. */
const save = () => {
  const { kept } = store.get();
  const own = session;
  return inOrder(async () => {
    const isCurrent = () => session === own && store.get().kept === kept;
    if (!isCurrent()) return;
    try {
      const { saved_at: savedAt } = await saveLatestResults(kept.snapshot);
      if (!isCurrent()) return;
      const saved = { ...kept, account, savedAt };
      writeTab(saved);
      update({ kept: saved, failed: null });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.status === 401) account = null; // the sign-in has ended
      update({ failed: account === null ? null : 'save' });
    }
  });
};

/** Ask the account for its results. Those in the tab stay visible meanwhile. */
export async function loadComparison(): Promise<void> {
  const { kept } = store.get();
  const own = session;
  update({ loading: !kept, failed: null });
  const isCurrent = () => session === own && store.get().kept === kept;
  try {
    const { comparison, snapshot, saved_at: savedAt } = await loadLatestResults();
    if (isCurrent()) keep(comparison && snapshot ? { comparison, snapshot, account, savedAt } : null);
  } catch {
    // Results that are already in the tab can still be used.
    if (isCurrent()) update({ loading: false, failed: kept ? null : 'load' });
  }
}

/** Results of a new full quiz. They replace the earlier ones, also in the account. */
export function keepComparison(comparison: ComparisonData, snapshot: string): void {
  keep({ comparison, snapshot, account: null, savedAt: null });
  if (account !== null) void save();
}

/** Someone has signed in, or was still signed in when the site opened. */
export function connectAccount(id: number): void {
  session += 1;
  account = id;
  const { kept } = store.get();
  if (kept?.account === null) {
    void save();
    return;
  }
  if (kept && kept.account !== id) keep(null); // another student's
  void loadComparison();
}

/** Clear the tab. The account keeps its copy. */
export function disconnectAccount(): void {
  session += 1;
  account = null;
  keep(null);
}

/** Delete the results in the tab and in the account. False if the server could not. */
export async function deleteComparison(): Promise<boolean> {
  const own = session;
  const { kept, failed } = store.get();
  if (account !== null && (kept || failed === 'load')) {
    update({ deleting: true, failed: null });
    try {
      await inOrder(deleteLatestResults);
    } catch {
      if (session === own) update({ deleting: false, failed: 'delete' });
      return false;
    }
    if (session !== own) return true;
  }
  keep(null);
  return true;
}

export const keptComparison = (): KeptComparison | null => store.get().kept;
export const isConnected = (): boolean => account !== null;
export const useComparison = (): State => useStore(store);
