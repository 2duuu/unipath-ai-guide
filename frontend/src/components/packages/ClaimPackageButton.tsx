/**
 * Button for getting a package. Purchases, upgrades and downgrades all go
 * through the checkout page; this button only decides where to send the
 * student and shows the current state.
 */

import { useState, useEffect } from 'react';
import { checkoutPath } from '@/lib/routes';
import { useNavigate } from 'react-router-dom';
import { Clock, CreditCard, TrendingUp, TrendingDown, BadgeCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getPackageInfo } from '@/services/packages';
import { PackageTier, isUpgrade, isDowngrade } from '@/lib/packages';
import { useToast } from '@/hooks/use-toast';
import { useCopy } from '@/i18n';
import { isPackageSoon } from '@/lib/services';
import { tabToken } from '@/services/tabSignIn';

interface ClaimPackageButtonProps {
  packageTier: PackageTier;
  className?: string;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'link';
  size?: 'default' | 'sm' | 'lg' | 'icon';
}

export function ClaimPackageButton({
  packageTier,
  className,
  variant = 'default',
  size = 'default',
}: ClaimPackageButtonProps) {
  const [currentPackageTier, setCurrentPackageTier] = useState<PackageTier | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();
  const en = useCopy();
  const t = en.packages.claim;

  useEffect(() => {
    if (tabToken() === null) return;
    getPackageInfo()
      .then((info) => setCurrentPackageTier(info.package_tier))
      // Not logged in or no package info yet: treat as the free tier.
      .catch(() => setCurrentPackageTier(PackageTier.FREE));
  }, []);

  const fromTier = currentPackageTier || PackageTier.FREE;
  const isOwnedPackage = currentPackageTier === packageTier;
  const isSoon = !isOwnedPackage && isPackageSoon(en, packageTier);

  const handleClick = () => {
    if (isOwnedPackage) {
      toast({ title: t.alreadyOwnedTitle, description: t.alreadyOwnedText });
      return;
    }
    navigate(checkoutPath(packageTier, fromTier));
  };

  const getButtonContent = () => {
    if (isOwnedPackage) {
      return <><BadgeCheck className="mr-2 h-4 w-4" />{t.currentPackage}</>;
    }
    if (isSoon) {
      return <><Clock className="mr-2 h-4 w-4" />{en.services.soon}</>;
    }
    if (fromTier === PackageTier.FREE || isUpgrade(fromTier, packageTier)) {
      return <><TrendingUp className="mr-2 h-4 w-4" />{t.upgrade}</>;
    }
    if (isDowngrade(fromTier, packageTier)) {
      return <><TrendingDown className="mr-2 h-4 w-4" />{t.downgrade}</>;
    }
    return <><CreditCard className="mr-2 h-4 w-4" />{t.getPackage}</>;
  };

  return (
    <Button
      onClick={handleClick}
      disabled={isOwnedPackage || isSoon}
      className={className}
      variant={isOwnedPackage || isSoon ? 'secondary' : variant}
      size={size}
    >
      {getButtonContent()}
    </Button>
  );
}
