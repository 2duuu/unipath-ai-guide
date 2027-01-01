/**
 * Button component to view package details
 * Shows package information without initiating purchase
 */

import { useState } from 'react';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PackageTier, PACKAGE_DETAILS } from '@/lib/packages';
import { PackageLines } from '@/components/packages/PackageLines';
import { ClaimPackageButton } from '@/components/packages/ClaimPackageButton';
import { isPackageSoon, packageLines, packageName } from '@/lib/services';
import { useCopy } from '@/i18n';

interface ViewPackageDetailsButtonProps {
  packageTier: PackageTier;
  className?: string;
  variant?: 'default' | 'outline' | 'secondary' | 'ghost' | 'link';
  size?: 'default' | 'sm' | 'lg' | 'icon';
}

export function ViewPackageDetailsButton({
  packageTier,
  className,
  variant = 'outline',
  size = 'default',
}: ViewPackageDetailsButtonProps) {
  const [showDetailsDialog, setShowDetailsDialog] = useState(false);
  const packageDetails = PACKAGE_DETAILS[packageTier];
  const en = useCopy();
  const t = en.packages.details;

  return (
    <>
      <Button
        onClick={() => setShowDetailsDialog(true)}
        className={className}
        variant={variant}
        size={size}
      >
        <Info className="mr-2 h-4 w-4" />
        {t.view}
      </Button>

      {/* Package Details Dialog */}
      <Dialog open={showDetailsDialog} onOpenChange={setShowDetailsDialog}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {packageName(en, packageTier)}
            </DialogTitle>
            <DialogDescription className="pt-2">
              {en.packages.descriptions[packageTier]}
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4">
            {/* Price */}
            <div className="mb-6">
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-bold">
                  €{packageDetails.price}
                </span>
                <span className="text-sm text-muted-foreground">{t.oneTimePayment}</span>
              </div>
              <div className="mt-2">
                <span className="text-green-600 font-semibold text-sm">
                  {t.freeDuringTesting}
                </span>
              </div>
            </div>

            {/* Features List */}
            <div className="rounded-lg bg-muted p-4">
              <h4 className="font-semibold mb-3">{t.whatsIncluded}</h4>
              <PackageLines lines={packageLines(en, packageTier)} />
            </div>

            {t.notes[packageTier] && <p className="mt-4 text-sm">{t.notes[packageTier]}</p>}

            {/* Info Box */}
            <div className="mt-4 bg-blue-50 dark:bg-blue-950 p-3 rounded border border-blue-200 dark:border-blue-800">
              <p className="text-sm text-blue-800 dark:text-blue-200">
                ℹ️ <strong>{t.noteLabel}</strong> {t.noteText}
              </p>
            </div>
          </div>

          <DialogFooter>
            {isPackageSoon(packageTier) && <ClaimPackageButton packageTier={packageTier} />}
            <Button 
              variant="outline" 
              onClick={() => setShowDetailsDialog(false)}
            >
              {en.common.close}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
