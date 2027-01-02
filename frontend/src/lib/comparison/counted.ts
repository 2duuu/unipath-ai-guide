/** Which pairs of programs the student without a package has compared. The server counts them. */
import { createStore, useStore } from '@/lib/store';
import { ApiError } from '@/services/api';
import { addComparison, getComparisons, type CountedPairs } from '@/services/comparisons';

interface State {
  /** null until they are loaded. */
  counted: CountedPairs | null;
  busy: boolean;
  failed: boolean;
}
const EMPTY: State = { counted: null, busy: false, failed: false };
const store = createStore<State>(EMPTY);
/** The latest request. The answer to an earlier one can be about another student. */
let latest = 0;

async function ask(request: () => Promise<CountedPairs>): Promise<boolean> {
  const own = ++latest;
  store.set({ ...store.get(), busy: true, failed: false });
  try {
    const counted = await request();
    if (own === latest) store.set({ counted, busy: false, failed: false });
    return own === latest;
  } catch (error) {
    if (own !== latest) return false;
    // Another tab used the last one.
    if (request !== getComparisons && error instanceof ApiError && error.status === 409) return ask(getComparisons).then(() => false);
    store.set({ ...store.get(), busy: false, failed: true });
    return false;
  }
}

export const loadCounted = () => ask(getComparisons);
/** Uses one of the free comparisons. False if it was not counted. */
export const countPair = (programIds: number[]) => ask(() => addComparison(programIds));

export function forgetCounted(): void {
  latest += 1;
  store.set(EMPTY);
}

export const isCounted = ({ limit, pairs }: CountedPairs, ids: number[]) =>
  limit === null || pairs.some((pair) => ids.every((id) => pair.includes(id)));

export const useCounted = (): State => useStore(store);
