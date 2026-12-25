import { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { loadApplications, reloadApplications, useApplicationsState } from '@/lib/applications';

/** The signed-in student's applications and dates. They are loaded again each time a page asks for them. */
export function useApplications() {
  const account = useAuth().user?.id;
  useEffect(() => {
    if (account !== undefined) void loadApplications();
  }, [account]);
  return useApplicationsState();
}

/** The same for the header of every page: loaded once, and again when the package changes. */
export function useKnownApplications() {
  const account = useAuth().user?.id;
  const state = useApplicationsState();
  const isLoaded = state.entries !== null;
  useEffect(() => {
    if (account === undefined) return;
    if (!isLoaded) void loadApplications();
    window.addEventListener('packageUpdated', reloadApplications);
    return () => window.removeEventListener('packageUpdated', reloadApplications);
  }, [account, isLoaded]);
  return state;
}
