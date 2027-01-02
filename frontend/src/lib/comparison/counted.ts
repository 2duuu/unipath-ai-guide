/** Which pairs of programs the student without a package has compared. The server counts them. */
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import { addComparison, getComparisons, type CountedPairs } from '@/services/comparisons';

interface State {
  /** null until they are loaded. */
  counted: CountedPairs | null;
  busy: boolean;
  /** What failed: loading, or counting this pair. */
  failed: 'load' | number[] | null;
}
const EMPTY: State = { counted: null, busy: false, failed: null };
const store = createStore<State>(EMPTY);
/** The latest request. The answer to an earlier one can be about another student. */
let latest = 0;

async function ask(request: () => Promise<CountedPairs>, pair: number[] | null = null): Promise<boolean> {
  const own = ++latest;
  store.set({ ...store.get(), busy: true, failed: null });
  try {
    const counted = await request();
    if (own === latest) store.set({ counted, busy: false, failed: null });
    return own === latest;
  } catch (error) {
    if (own !== latest) return false;
    // Another tab used the last one.
    if (pair && error instanceof ApiError && error.status === 409) return ask(getComparisons).then(() => false);
    const { counted } = store.get();
    // "Unlimited" can be from before the package ended.
    store.set({ counted: counted?.limit === null ? null : counted, busy: false, failed: pair ?? 'load' });
    return false;
  }
}

export const loadCounted = () => ask(getComparisons);
/** Uses one of the free comparisons. False if it was not counted. */
export const countPair = (programIds: number[]) => ask(() => addComparison(programIds), programIds);

export function forgetCounted(): void {
  latest += 1;
  store.set(EMPTY);
}

export const isCounted = ({ limit, pairs }: CountedPairs, ids: number[]) =>
  limit === null || pairs.some((pair) => ids.every((id) => pair.includes(id)));

/** What is known now, outside a component. */
export const countedNow = () => store.get().counted;
export const useCounted = (): State => useStore(store);
