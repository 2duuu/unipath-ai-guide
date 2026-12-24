import { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { loadApplications, useApplicationsState } from '@/lib/applications';

/** The signed-in student's applications and dates. They are loaded again each time a page asks for them. */
export function useApplications() {
  const account = useAuth().user?.id;
  useEffect(() => {
    if (account !== undefined) void loadApplications();
  }, [account]);
  return useApplicationsState();
}
