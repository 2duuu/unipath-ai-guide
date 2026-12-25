/**
 * The comparison from the latest full quiz, which stays after the quiz: in this tab
 * (sessionStorage) and, for signed-in students, in their account. It never holds the answers.
 * Contract: "Results that stay" in docs/contracts.md
 */
import { BASIC_MAX_COMPARED, MAX_COMPARED, programSelection } from '@/lib/comparison/selection';
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import { deleteLatestResults, loadLatestResults, saveLatestResults } from '@/services/savedQuizzes';
import type { ComparisonData } from '@/types/quiz';

const TAB_KEY = 'comparisonResults';

export interface KeptComparison {
  comparison: ComparisonData;
  /** Encrypted by the server; downloads send it back. */
  snapshot: string;
  /** Whose results these are, saved or not. Null if nobody has signed in since the quiz. */
  account: number | null;
  /** When they were saved in that account. */
  savedAt: string | null;
}

interface State {
  kept: KeptComparison | null;
  /** The account is asked for results and there are none to show yet. */
  loading: boolean;
  deleting: boolean;
  /** `signIn`, `deleteSignIn`: not saved or not deleted, because the sign-in has ended. */
  failed: 'load' | 'save' | 'signIn' | 'delete' | 'deleteSignIn' | null;
}

function readTab(): KeptComparison | null {
  try {
    const content = sessionStorage.getItem(TAB_KEY);
    if (content === null) return null;
    const kept = JSON.parse(content);
    // Results from before the free comparison (0027) have no access, and the server refuses their snapshot.
    if (Array.isArray(kept?.comparison?.programs) && ['basic', 'full'].includes(kept.comparison.access) && typeof kept.snapshot === 'string') {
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
const followAccess = () =>
  programSelection.setMax(store.get().kept?.comparison.access === 'basic' ? BASIC_MAX_COMPARED : MAX_COMPARED);
followAccess();
store.subscribe(followAccess);
/** The account of the student in this tab, also after the sign-in has ended. */
let account: number | null = null;
/** Changes when someone signs in or out, so that late answers for the person before are ignored. */
let session = 0;
/** Requests that change the account's copy run one after the other. */
let queue: Promise<unknown> = Promise.resolve();

const update = (change: Partial<State>) => store.set({ ...store.get(), ...change });

function keep(kept: KeptComparison | null) {
  writeTab(kept);
  show(kept);
}

/** Only on the page, without changing what the tab stores. */
function show(kept: KeptComparison | null) {
  update({ kept, ...idle });
  programSelection.keepOnly((kept?.comparison.programs ?? []).map((program) => program.program_id));
}

const inOrder = <T>(task: () => Promise<T>): Promise<T> => {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
};

const signInEnded = (error: unknown) => error instanceof ApiError && error.status === 401;

/** Save the results in this tab to the account, unless newer ones have replaced them. */
const save = () => {
  const { kept } = store.get();
  const own = session;
  return inOrder(async () => {
    const isCurrent = () => session === own && store.get().kept === kept;
    if (!isCurrent()) return;
    try {
      const { saved_at: savedAt, comparison } = await saveLatestResults(kept.snapshot);
      if (!isCurrent()) return;
      // What the account's package includes, which can be more than before signing in. A server from before a release has none.
      const saved = { ...kept, comparison: comparison ?? kept.comparison, savedAt };
      writeTab(saved);
      update({ kept: saved, failed: null });
    } catch (error) {
      if (!isCurrent()) return;
      update({ failed: signInEnded(error) ? 'signIn' : 'save' });
    }
  });
};

/** The latest load. The answer to an earlier one can be from before the package changed. */
let latestLoad = 0;

/** Ask the account for its results. Those in the tab stay visible meanwhile. */
export async function loadComparison(): Promise<void> {
  const { kept } = store.get();
  const own = session;
  const load = ++latestLoad;
  update({ loading: !kept, failed: null });
  const isCurrent = () => session === own && latestLoad === load && store.get().kept === kept && !store.get().deleting;
  try {
    const { comparison, snapshot, saved_at: savedAt } = await loadLatestResults();
    if (isCurrent()) keep(comparison && snapshot ? { comparison, snapshot, account, savedAt } : null);
  } catch {
    // Results that are already in the tab can still be used.
    if (isCurrent()) update({ loading: false, failed: kept ? null : 'load' });
  }
}

/** The package has changed, so the server shows more or less of the same results. Unsaved ones are saved, never replaced. */
async function followPackage(): Promise<void> {
  const own = session;
  await queue; // a save that started with the package before
  if (session !== own || account === null) return;
  const { kept } = store.get();
  await (kept && !kept.savedAt ? save() : loadComparison());
}
window.addEventListener('packageUpdated', () => void followPackage());

/** Results of a new full quiz. They replace the earlier ones, also in the account. */
export function keepComparison(comparison: ComparisonData, snapshot: string): void {
  keep({ comparison, snapshot, account, savedAt: null });
  if (account !== null) void save();
}

/** Someone has signed in, or was still signed in when the site opened. */
export function connectAccount(id: number): void {
  session += 1;
  account = id;
  // Results can still wait in the tab after a sign-in that could not be checked.
  update({ kept: store.get().kept ?? readTab(), ...idle });
  const { kept } = store.get();
  const isTheirs = kept && (kept.account === null || kept.account === id);
  if (kept && !isTheirs) keep(null);
  if (isTheirs && !kept.savedAt) {
    // From now on they belong to this account, also if saving fails.
    if (kept.account === null) keep({ ...kept, account: id });
    void save();
  } else void loadComparison();
}

/**
 * The site opened without a sign-in: results of an account that was signed in before are not shown.
 * If the sign-in only could not be checked, they stay stored in the tab for the next page.
 */
export function openedSignedOut(isUnchecked: boolean): void {
  const { kept } = store.get();
  if (!kept || kept.account === null) return;
  if (isUnchecked) show(null);
  else keep(null);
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
  const student = account;
  const { kept, failed } = store.get();
  const isSame = () => store.get().kept?.snapshot === kept?.snapshot;
  if (account !== null && (kept || failed === 'load')) {
    update({ deleting: true, failed: null });
    try {
      await inOrder(async () => {
        // It may have waited. The next student's results are not to be deleted.
        if (account === student) await deleteLatestResults();
      });
    } catch (error) {
      const failure = signInEnded(error) ? 'deleteSignIn' : 'delete';
      if (session === own) update({ deleting: false, ...(isSame() ? { failed: failure } : {}) });
      return false;
    }
    if (session !== own) {
      // The same student signed in again meanwhile: what the tab says is saved may be gone.
      if (account === student && store.get().kept?.savedAt) await loadComparison();
      return true;
    }
    // A new full quiz was finished meanwhile. Saving it comes after the deletion.
    if (!isSame()) {
      update({ deleting: false });
      return true;
    }
  }
  keep(null);
  return true;
}

export const useComparison = (): State => useStore(store);
