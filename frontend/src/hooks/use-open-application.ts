/** The application whose letter or request is open. */
import { useRef } from 'react';
import type { Application } from '@/services/applications';

/** Deleted in another tab, it stays while there is text to be copied. */
export function useOpenApplication(applications: Application[], open: number | null, hasText: (application: number) => boolean): Application | null {
  const known = useRef<Application | null>(null);
  const found = applications.find(({ id }) => id === open);
  if (found) known.current = found;
  return found ?? (open !== null && known.current?.id === open && hasText(open) ? known.current : null);
}
