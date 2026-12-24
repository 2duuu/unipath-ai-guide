/**
 * Whose sign-in this tab uses. All tabs share localStorage, but each tab shows one student, and its
 * requests must never go to the account of someone who signed in in another tab.
 * Contract: "Whose sign-in a tab uses" in docs/contracts.md
 */
const ACCESS = 'access_token';
const REFRESH = 'refresh_token';

const stored = () => localStorage.getItem(ACCESS);

/** The latest token of the student in this tab. */
let own = stored();
/** The stored token was gone at some point, so `own` must not be sent again. */
let ended = false;

/** The account in a token, only to compare tokens. The server alone checks them. */
function accountOf(token: string): unknown {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload))?.user_id ?? null;
  } catch {
    return null;
  }
}

function isOwn(token: string | null): boolean {
  if (token === null || own === null) return false;
  if (token === own) return true;
  const account = accountOf(token);
  return account !== null && account === accountOf(own);
}

function removeStored() {
  localStorage.removeItem(ACCESS);
  localStorage.removeItem(REFRESH);
}

window.addEventListener('storage', ({ key, newValue }) => {
  // The key is null when everything was cleared.
  if ((key === ACCESS || key === null) && newValue === null) ended = true;
});

/** The token for a request, or null if this tab counts as signed out. */
export function tabToken(): string | null {
  if (own === null) return null;
  const now = stored();
  if (isOwn(now)) {
    own = now; // it can be newer, from another tab
    ended = false;
  } else if (now === null) ended = true;
  return ended ? null : own;
}

/** Whether a student has signed in in this tab, also if that sign-in has ended since. */
export const hasTabSignIn = (): boolean => own !== null;

export function signInTab(accessToken: string, refreshToken: string): void {
  own = accessToken;
  ended = false;
  localStorage.setItem(ACCESS, accessToken);
  localStorage.setItem(REFRESH, refreshToken);
}

/** The student signs out. Someone else's sign-in in another tab stays. */
export function signOutTab(): void {
  if (isOwn(stored())) removeStored();
  own = null;
}

/** The server did not accept this token. A newer one, from another tab or a sign-in meanwhile, stays. */
export function refuseTabToken(token: string): void {
  if (stored() === token) removeStored();
  uncheckedTabToken(token);
}

/** The server could not be asked about this token. It stays stored for the next page. */
export function uncheckedTabToken(token: string): void {
  if (own === token) own = null;
}

/** Whether a reload would sign someone in. */
export const hasStoredSignIn = (): boolean => stored() !== null;
