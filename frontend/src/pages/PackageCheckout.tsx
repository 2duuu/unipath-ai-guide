/**
 * Package Checkout Page
 * Displays package details and allows user to confirm purchase
 */

import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, Info, CreditCard, ArrowLeft, Loader2, AlertTriangle, TrendingUp, TrendingDown, X, ArrowRight, BadgeCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { PackageTier, PACKAGE_DETAILS, isDowngrade, isUpgrade } from '@/lib/packages';
import { claimPackage, getPackageInfo } from '@/services/packages';
import { useToast } from '@/hooks/use-toast';
import { useCopy } from "@/i18n";
import { ROUTES, checkoutPath } from '@/lib/routes';

const PACKAGE_TIERS: readonly string[] = Object.values(PackageTier);

// Query parameters come from the address bar, so only exact tier IDs are accepted.
const parseTier = (value: string | null): PackageTier | null =>
  value !== null && PACKAGE_TIERS.includes(value) ? (value as PackageTier) : null;

const PackageCheckout = () => {
  const en = useCopy();
  const t = en.checkout;
  const PACKAGE_FEATURES = t.features;
  const PACKAGE_BENEFITS = t.benefits;

  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  
  const packageTierParam = parseTier(searchParams.get('package'));
  const fromTierParam = parseTier(searchParams.get('from'));
  const [isProcessing, setIsProcessing] = useState(false);
  const [showPaymentDialog, setShowPaymentDialog] = useState(false);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [currentPackage, setCurrentPackage] = useState<PackageTier | null>(null);
  
  const isOwnedPackage = currentPackage && packageTierParam && currentPackage === packageTierParam;
  const isDowngradeFlow = fromTierParam && packageTierParam && isDowngrade(fromTierParam, packageTierParam);
  const isUpgradeFlow = fromTierParam && packageTierParam && isUpgrade(fromTierParam, packageTierParam) && !isOwnedPackage;

  useEffect(() => {
    if (!packageTierParam) {
      navigate(ROUTES.packages);
      return;
    }
    
    loadCurrentPackage();
  }, [packageTierParam, navigate]);

  const loadCurrentPackage = async () => {
    try {
      const info = await getPackageInfo();
      setCurrentPackage(info.package_tier);
    } catch (error) {
      setCurrentPackage(PackageTier.FREE);
    }
  };

  if (!packageTierParam) return null;

  const packageDetails = PACKAGE_DETAILS[packageTierParam];
  const features = PACKAGE_FEATURES[packageTierParam] || [];
  const benefits = PACKAGE_BENEFITS[packageTierParam] || [];

  // Calculate upgrade price (difference between packages)
  const getUpgradePrice = (): number => {
    if (isDowngradeFlow || packageTierParam === PackageTier.FREE) {
      return 0;
    }
    
    if (isUpgradeFlow && fromTierParam) {
      const currentPrice = parseFloat(PACKAGE_DETAILS[fromTierParam].price);
      const newPrice = parseFloat(packageDetails.price);
      return Math.max(0, newPrice - currentPrice);
    }
    
    // New purchase (from FREE or no package)
    return parseFloat(packageDetails.price);
  };

  const upgradePrice = getUpgradePrice();
  const displayPrice = upgradePrice.toFixed(2);

  // Get next package in circular loop (includes FREE)
  const getNextPackage = (): PackageTier => {
    const allPackages = [
      PackageTier.FREE,
      PackageTier.DECISION_CLARITY,
      PackageTier.APPLICATION_PREP,
      PackageTier.GUIDED_SUPPORT,
    ];
    const currentIndex = allPackages.indexOf(packageTierParam);
    const nextIndex = (currentIndex + 1) % allPackages.length;
    return allPackages[nextIndex];
  };

  const handleViewNextPackage = () => {
    const nextPackage = getNextPackage();
    // Use the user's actual current package (not the viewed package) to determine upgrade/downgrade
    const fromPackage = currentPackage || PackageTier.FREE;
    navigate(checkoutPath(nextPackage, fromPackage));
  };

  const handleConfirmPurchase = () => {
    setShowPaymentDialog(true);
  };

  const handlePaymentConfirm = async () => {
    setShowPaymentDialog(false);
    setIsProcessing(true);

    try {
      // Simulate payment gateway processing
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Claim package
      const result = await claimPackage(packageTierParam);

      // Dispatch event to update navbar
      window.dispatchEvent(new CustomEvent('packageUpdated'));

      setShowSuccessDialog(true);

      toast({
        title: t.paymentSuccessToast,
        description: result.message,
      });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : t.paymentErrorFallback;
      toast({
        title: en.common.error,
        description: errorMessage,
        variant: 'destructive',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      
      <div className="container mx-auto px-4 py-8 pt-24">
        <div className="max-w-6xl mx-auto">
          {/* Back Button */}
          <Button
            variant="ghost"
            onClick={() => navigate(ROUTES.packages)}
            className="mb-6"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            {t.backToPackages}
          </Button>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Left Column - Package Details */}
            <div className="lg:col-span-2 space-y-6">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
              >
                <Card className={isDowngradeFlow ? 'border-orange-500 border-2' : isUpgradeFlow ? 'border-green-600 border-2' : isOwnedPackage ? 'border-blue-500 border-2' : ''}>
                  <CardHeader>
                    <div className="flex items-center gap-2 mb-2">
                      {isDowngradeFlow ? (
                        <>
                          <AlertTriangle className="h-5 w-5 text-orange-500" />
                          <span className="text-sm font-semibold text-orange-500">{t.downgrade}</span>
                        </>
                      ) : isOwnedPackage ? (
                        <>
                          <BadgeCheck className="h-5 w-5 text-blue-500" />
                          <span className="text-sm font-semibold text-blue-500">{t.currentPackage}</span>
                        </>
                      ) : (
                        <>
                          <TrendingUp className="h-5 w-5 text-green-600" />
                          <span className="text-sm font-semibold text-green-600">{t.upgrade}</span>
                        </>
                      )}
                    </div>
                    <CardTitle className="text-3xl">{packageDetails.displayName}</CardTitle>
                    <div className="text-lg text-muted-foreground mt-2">
                      {en.packages.descriptions[packageTierParam]}
                    </div>
                    {isDowngradeFlow && fromTierParam && (
                      <div className="mt-4 p-3 bg-orange-50 dark:bg-orange-950 rounded-lg border border-orange-200 dark:border-orange-800">
                        <p className="text-sm text-orange-800 dark:text-orange-200">
                          <strong>{t.warningLabel}</strong> {t.downgradeNotice(PACKAGE_DETAILS[fromTierParam].displayName, packageDetails.displayName)}
                        </p>
                      </div>
                    )}
                    {isUpgradeFlow && fromTierParam && (
                      <div className="mt-4 p-3 bg-green-50 dark:bg-green-950 rounded-lg border border-green-200 dark:border-green-800">
                        <p className="text-sm text-green-800 dark:text-green-200">
                          <strong>{t.upgradeLabel}</strong> {t.upgradeNotice(PACKAGE_DETAILS[fromTierParam].displayName, packageDetails.displayName)}
                        </p>
                      </div>
                    )}
                    {isOwnedPackage && (
                      <div className="mt-4 p-3 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                        <p className="text-sm text-blue-800 dark:text-blue-200">
                          <strong>{t.activeLabel}</strong> {t.activeNotice}
                        </p>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-6">
                    {/* New Features Highlight for Upgrade */}
                    {isUpgradeFlow && fromTierParam && (
                      <div className="bg-green-50 dark:bg-green-950 p-4 rounded-lg border border-green-200 dark:border-green-800">
                        <div className="flex items-start gap-3 mb-3">
                          <TrendingUp className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
                          <div>
                            <h3 className="font-semibold text-lg text-green-900 dark:text-green-100 mb-2">
                              {t.newFeaturesTitle}
                            </h3>
                            <p className="text-sm text-green-800 dark:text-green-200 mb-3">
                              {t.newFeaturesIntro(packageDetails.displayName)}
                            </p>
                          </div>
                        </div>
                        <ul className="space-y-2 ml-8">
                          {PACKAGE_FEATURES[packageTierParam]
                            ?.filter(feature => !PACKAGE_FEATURES[fromTierParam]?.includes(feature))
                            .map((feature, i) => (
                              <li key={i} className="flex items-start gap-2 text-sm text-green-800 dark:text-green-200">
                                <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
                                <span>{feature}</span>
                              </li>
                            ))
                          }
                        </ul>
                      </div>
                    )}
                    
                    {/* Lost Features Warning for Downgrade */}
                    {isDowngradeFlow && fromTierParam && (
                      <div className="bg-orange-50 dark:bg-orange-950 p-4 rounded-lg border border-orange-200 dark:border-orange-800">
                        <div className="flex items-start gap-3 mb-3">
                          <AlertTriangle className="h-5 w-5 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                          <div>
                            <h3 className="font-semibold text-lg text-orange-900 dark:text-orange-100 mb-2">
                              {t.lostFeaturesTitle}
                            </h3>
                            <p className="text-sm text-orange-800 dark:text-orange-200 mb-3">
                              {t.lostFeaturesIntro(packageDetails.displayName)}
                            </p>
                          </div>
                        </div>
                        <ul className="space-y-2 ml-8">
                          {PACKAGE_FEATURES[fromTierParam]
                            ?.filter(feature => !PACKAGE_FEATURES[packageTierParam]?.includes(feature))
                            .map((feature, i) => (
                              <li key={i} className="flex items-start gap-2 text-sm text-orange-800 dark:text-orange-200">
                                <X className="w-4 h-4 text-orange-600 dark:text-orange-400 mt-0.5 flex-shrink-0" />
                                <span>{feature}</span>
                              </li>
                            ))
                          }
                        </ul>
                      </div>
                    )}
                    
                    {/* Main Benefits Grid */}
                    <div>
                      <h3 className="font-semibold text-lg mb-4">
                        {isDowngradeFlow ? t.benefitsTitle.downgrade : isUpgradeFlow ? t.benefitsTitle.upgrade : isOwnedPackage ? t.benefitsTitle.owned : t.benefitsTitle.default}
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {benefits.slice(0, 6).map((benefit, index) => (
                          <div key={index} className="p-4 rounded-lg bg-muted">
                            <div className="flex items-start gap-2">
                              <CheckCircle2 className="h-5 w-5 text-primary mt-0.5 flex-shrink-0" />
                              <div>
                                <div className="font-medium text-sm">{benefit.title}</div>
                                <div className="text-xs text-muted-foreground mt-1">
                                  {benefit.description}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* What You Get */}
                    <div>
                      <h3 className="font-semibold text-lg mb-4">{t.whatYouGet}</h3>
                      <div className="space-y-2">
                        {features.map((feature, index) => (
                          <div key={index} className="flex items-start gap-2">
                            <Info className="h-5 w-5 text-blue-600 mt-0.5 flex-shrink-0" />
                            <span className="text-sm">{feature}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Disclaimer */}
                    <div className="mt-6 p-4 rounded-lg bg-muted text-sm text-muted-foreground italic">
                      {t.disclaimer}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </div>

            {/* Right Column - Payment Summary */}
            <div className="lg:col-span-1">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="sticky top-24"
              >
                <Card className={isDowngradeFlow ? 'border-orange-500 border-2' : isUpgradeFlow ? 'border-green-600 border-2' : isOwnedPackage ? 'border-blue-500 border-2' : ''}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      {isDowngradeFlow ? (
                        <>
                          <TrendingDown className="h-5 w-5 text-orange-500" />
                          <span>{t.summaryTitle.downgrade}</span>
                        </>
                      ) : isUpgradeFlow ? (
                        <>
                          <TrendingUp className="h-5 w-5 text-green-600" />
                          <span>{t.summaryTitle.upgrade}</span>
                        </>
                      ) : isOwnedPackage ? (
                        <>
                          <BadgeCheck className="h-5 w-5 text-blue-500" />
                          <span>{t.summaryTitle.owned}</span>
                        </>
                      ) : (
                        <>
                          <TrendingUp className="h-5 w-5 text-green-600" />
                          <span>{t.summaryTitle.default}</span>
                        </>
                      )}
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {isDowngradeFlow
                        ? t.summaryText.downgrade
                        : isUpgradeFlow
                        ? t.summaryText.upgrade
                        : isOwnedPackage
                        ? t.summaryText.owned
                        : t.summaryText.default}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="text-sm text-muted-foreground mb-1">{t.total}</div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-4xl font-bold">€{displayPrice}</span>
                      </div>
                      {isUpgradeFlow && fromTierParam && upgradePrice !== parseFloat(packageDetails.price) && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {t.priceBreakdown(packageDetails.price, PACKAGE_DETAILS[fromTierParam].price)}
                        </div>
                      )}
                      <div className="text-sm text-muted-foreground">{packageTierParam === PackageTier.FREE || isDowngradeFlow ? t.freeLabel : t.vatIncluded}</div>
                      <div className="mt-2">
                        {isDowngradeFlow ? (
                          <span className="text-orange-600 font-semibold text-sm">
                            {t.downgradeIsFree}
                          </span>
                        ) : packageTierParam === PackageTier.FREE ? (
                          <span className="text-blue-600 font-semibold text-sm">
                            {t.freeForever}
                          </span>
                        ) : isUpgradeFlow && upgradePrice < parseFloat(packageDetails.price) ? (
                          <span className="text-green-600 font-semibold text-sm">
                            {t.payDifference}
                          </span>
                        ) : (
                          <span className="text-green-600 font-semibold text-sm">
                            {t.freeDuringTesting}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isOwnedPackage && (
                      <Button
                        onClick={handleConfirmPurchase}
                        disabled={isProcessing}
                        className="w-full"
                        size="lg"
                        variant={isDowngradeFlow ? 'destructive' : 'default'}
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            {en.common.processing}
                          </>
                        ) : isDowngradeFlow ? (
                          <>
                            <TrendingDown className="mr-2 h-4 w-4" />
                            {t.confirmDowngrade}
                          </>
                        ) : isUpgradeFlow ? (
                          <>
                            <TrendingUp className="mr-2 h-4 w-4" />
                            {t.confirmUpgrade}
                          </>
                        ) : packageTierParam === PackageTier.FREE ? (
                          <>
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                            {t.activateFree}
                          </>
                        ) : (
                          <>
                            <CreditCard className="mr-2 h-4 w-4" />
                            {t.confirmPackage}
                          </>
                        )}
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      onClick={handleViewNextPackage}
                      className="w-full"
                    >
                      {t.nextPackage}
                      <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            </div>
          </div>
        </div>
      </div>

      {/* Payment Gateway Dialog */}
      <Dialog open={showPaymentDialog} onOpenChange={setShowPaymentDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {isDowngradeFlow ? (
                <>
                  <AlertTriangle className="h-5 w-5 text-orange-500" />
                  <span>{t.dialogTitle.downgrade}</span>
                </>
              ) : isUpgradeFlow ? (
                <>
                  <TrendingUp className="h-5 w-5 text-green-600" />
                  <span>{t.dialogTitle.upgrade}</span>
                </>
              ) : (
                <>
                  <CreditCard className="h-5 w-5 text-primary" />
                  <span>{t.dialogTitle.default}</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="pt-4">
              {isDowngradeFlow
                ? t.dialogDescription.downgrade(packageDetails.displayName)
                : isUpgradeFlow
                ? t.dialogDescription.upgrade(packageDetails.displayName)
                : t.dialogDescription.default(packageDetails.displayName)}
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4">
            <div className="rounded-lg bg-muted p-4">
              <h4 className="font-semibold mb-2">{t.paymentDetails}</h4>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span>{t.packageLabel}</span>
                  <span className="font-medium">{packageDetails.displayName}</span>
                </div>
                {isUpgradeFlow && fromTierParam && upgradePrice !== parseFloat(packageDetails.price) && (
                  <>
                    <div className="flex justify-between">
                      <span>{t.newPackagePrice}</span>
                      <span className="font-medium">€{packageDetails.price}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>{t.currentPackagePrice}</span>
                      <span className="font-medium">-€{PACKAGE_DETAILS[fromTierParam].price}</span>
                    </div>
                    <div className="border-t pt-2 mt-2"></div>
                  </>
                )}
                <div className="flex justify-between">
                  <span>{isUpgradeFlow && upgradePrice !== parseFloat(packageDetails.price) ? t.amountDueDifference : t.priceLabel}</span>
                  <span className="font-medium">€{displayPrice}</span>
                </div>
                <div className="flex justify-between">
                  <span>{t.vatLabel}</span>
                  <span className="font-medium">{isDowngradeFlow || packageTierParam === PackageTier.FREE ? t.notApplicable : t.vatIncludedShort}</span>
                </div>
              </div>
              <div className="mt-4 bg-green-50 dark:bg-green-950 p-3 rounded border border-green-200 dark:border-green-800">
                <p className="text-sm text-green-800 dark:text-green-200">
                  {isDowngradeFlow ? (
                    <>
                      🎉 <strong>{t.freeDowngradeLabel}</strong> {t.freeDowngradeText}
                    </>
                  ) : packageTierParam === PackageTier.FREE ? (
                    <>
                      🎉 <strong>{t.freePackageLabel}</strong> {t.freePackageText}
                    </>
                  ) : (
                    <>
                      🎉 <strong>{t.testingLabel}</strong> {t.testingText}
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => setShowPaymentDialog(false)}
            >
              {en.common.cancel}
            </Button>
            <Button onClick={handlePaymentConfirm}>
              {t.confirmPayment}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-600" />
              {isDowngradeFlow ? t.successTitle.downgrade : isUpgradeFlow ? t.successTitle.upgrade : t.successTitle.default}
            </DialogTitle>
            <DialogDescription className="pt-4">
              {isDowngradeFlow
                ? t.successDescription.downgrade(packageDetails.displayName)
                : isUpgradeFlow
                ? t.successDescription.upgrade(packageDetails.displayName)
                : t.successDescription.default(packageDetails.displayName)}
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4">
            <div className={`rounded-lg p-4 ${
              isDowngradeFlow 
                ? 'bg-orange-50 dark:bg-orange-950'
                : isUpgradeFlow
                ? 'bg-green-50 dark:bg-green-950'
                : 'bg-green-50 dark:bg-green-950'
            }`}>
              <h4 className={`font-semibold mb-2 ${
                isDowngradeFlow
                  ? 'text-orange-900 dark:text-orange-100'
                  : isUpgradeFlow
                  ? 'text-green-900 dark:text-green-100'
                  : 'text-green-900 dark:text-green-100'
              }`}>
                {isDowngradeFlow ? t.successHeading.downgrade : isUpgradeFlow ? t.successHeading.upgrade : t.successHeading.default}
              </h4>
              <p className={`text-sm ${
                isDowngradeFlow
                  ? 'text-orange-800 dark:text-orange-200'
                  : isUpgradeFlow
                  ? 'text-green-800 dark:text-green-200'
                  : 'text-green-800 dark:text-green-200'
              }`}>
                {isDowngradeFlow
                  ? t.successText.downgrade
                  : t.successText.default}
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button 
              variant="outline"
              onClick={() => navigate(ROUTES.packages)}
            >
              {t.seeOtherPackages}
            </Button>
            <Button onClick={() => navigate(ROUTES.account)}>
              {t.goToProfile}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default PackageCheckout;
