import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { PackageFeature, hasFeature } from '@/lib/packages';
import { getPackageInfo } from '@/services/packages';

/** The request that is running, for all the programs on a page. */
let asking: ReturnType<typeof getPackageInfo> | null = null;
function ask() {
  if (!asking) {
    asking = getPackageInfo();
    const isDone = () => { asking = null; };
    asking.then(isDone, isDone);
  }
  return asking;
}

/** Whether the student's package has the cost calculator now. */
export function useCostCalculator(): boolean {
  const account = useAuth().user?.id;
  const [isIncluded, setIsIncluded] = useState(false);
  useEffect(() => {
    setIsIncluded(false);
    if (account === undefined) return;
    let isCurrent = true;
    const check = () => ask()
      .then((info) => isCurrent && setIsIncluded(hasFeature(info, PackageFeature.COST_CALCULATOR)))
      .catch(() => undefined); // then there is no button
    void check();
    window.addEventListener('packageUpdated', check);
    return () => {
      isCurrent = false;
      window.removeEventListener('packageUpdated', check);
    };
  }, [account]);
  return isIncluded;
}
