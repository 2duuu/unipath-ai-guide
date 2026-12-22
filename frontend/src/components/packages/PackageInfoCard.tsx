/**
 * Component to display user's package info and feature access
 */

import { useState, useEffect } from 'react';
import { getPackageInfo } from '@/services/packages';
import { PackageInfo, PACKAGE_DETAILS } from '@/lib/packages';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2 } from 'lucide-react';
import { useCopy } from '@/i18n';

export function PackageInfoCard() {
  const en = useCopy();
  const t = en.packages.info;
  const [packageInfo, setPackageInfo] = useState<PackageInfo | null>(null);
  const [loading, setLoading] = useState(true);
  // Server message, or '' for "failed without a message"; null when no error.
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadPackageInfo();
  }, []);

  const loadPackageInfo = async () => {
    try {
      setLoading(true);
      setError(null);
      const info = await getPackageInfo();
      setPackageInfo(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : '');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.title}</CardTitle>
          <CardDescription>{en.common.loading}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (error !== null) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.title}</CardTitle>
          <CardDescription className="text-destructive">{error || t.loadError}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  if (!packageInfo) {
    return null;
  }

  const packageDetails = PACKAGE_DETAILS[packageInfo.package_tier];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{packageDetails.displayName}</CardTitle>
            <CardDescription>{en.packages.descriptions[packageInfo.package_tier]}</CardDescription>
          </div>
          <Badge variant="default" className="text-lg">
            {packageDetails.price === '0' ? en.common.free : `€${packageDetails.price}`}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {packageInfo.purchased_at && (
            <div className="text-sm text-muted-foreground">
              {t.purchased(en.format.date(packageInfo.purchased_at))}
            </div>
          )}
          
          <div>
            <h4 className="font-semibold mb-2">{t.availableFeatures}</h4>
            <ul className="space-y-2">
              {packageInfo.features.map((feature) => (
                <li key={feature} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  <span className="text-sm">{en.packageFeatures[feature]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
