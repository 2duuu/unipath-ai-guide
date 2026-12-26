import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PackageFeature, hasFeature } from '@/lib/packages';
import { getPackageInfo } from '@/services/packages';

/** Whether the student's package has the full comparison now. Asked only if `needed`. */
export function useFullAccess(needed: boolean): boolean {
  const account = useAuth().user?.id;
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    setIsFull(false);
    if (!needed || account === undefined) return;
    let isCurrent = true;
    const ask = () => getPackageInfo()
      .then((info) => isCurrent && setIsFull(hasFeature(info, PackageFeature.TRADEOFF_ANALYSIS)))
      .catch(() => undefined); // then the locks stay
    void ask();
    window.addEventListener('packageUpdated', ask);
    return () => {
      isCurrent = false;
      window.removeEventListener('packageUpdated', ask);
    };
  }, [needed, account]);
  return isFull;
}
