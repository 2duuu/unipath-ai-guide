import { motion } from "framer-motion";
import { Check, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { PACKAGE_DETAILS, PackageTier } from "@/lib/packages";
import { getPackageInfo } from "@/services/packages";
import { useCopy } from "@/i18n";
import { checkoutPath } from "@/lib/routes";

const PLAN_TIERS = [PackageTier.DECISION_CLARITY, PackageTier.APPLICATION_PREP, PackageTier.GUIDED_SUPPORT];
const POPULAR_TIER = PackageTier.DECISION_CLARITY;

const PricingSection = () => {
  const en = useCopy();
  const navigate = useNavigate();
  const plans = PLAN_TIERS.map((tier) => ({
    tier,
    name: PACKAGE_DETAILS[tier].name,
    subtitle: PACKAGE_DETAILS[tier].displayName,
    price: PACKAGE_DETAILS[tier].price,
    description: en.pricing.descriptions[tier],
    features: en.pricing.features[tier].map((text) => ({ text, included: true })),
    popular: tier === POPULAR_TIER,
    detailedInfo: { ...en.pricing.detailed[tier], subtitle: PACKAGE_DETAILS[tier].name },
  }));
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedTier, setSelectedTier] = useState<PackageTier | null>(null);
  const selectedPlan = plans.find((plan) => plan.tier === selectedTier) ?? null;
  const [currentPackage, setCurrentPackage] = useState<PackageTier | null>(null);

  useEffect(() => {
    loadCurrentPackage();
  }, []);

  const loadCurrentPackage = async () => {
    try {
      const info = await getPackageInfo();
      setCurrentPackage(info.package_tier);
    } catch (error) {
      setCurrentPackage(PackageTier.FREE);
    }
  };

  const handleViewDetails = (plan: (typeof plans)[number]) => {
    setSelectedTier(plan.tier);
    setIsDialogOpen(true);
  };

  const handleChoosePlan = () => {
    if (!selectedPlan) return;
    
    const targetTier = selectedPlan.tier;
    const fromTier = currentPackage || PackageTier.FREE;
    
    // Navigate to checkout page with from parameter
    navigate(checkoutPath(targetTier, fromTier));
  };

  return (
    <section className="py-20 md:py-28 bg-background" id="pricing">
      <div className="container mx-auto px-4">
        {/* Pricing Cards */}
        <div className="grid md:grid-cols-3 gap-6 md:gap-8 max-w-6xl mx-auto">
          {plans.map((plan, index) => (
            <motion.div
              key={plan.name}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: index * 0.1 }}
              className="relative"
            >
              {plan.popular && (
                <div className="absolute -top-3 left-1/2 transform -translate-x-1/2 z-10">
                  <Badge className="bg-[#F59E0B] hover:bg-[#F59E0B] text-white px-4 py-1 text-sm font-semibold">
                    {en.common.popular}
                  </Badge>
                </div>
              )}

              <Card 
                className={`flex flex-col h-full ${
                  plan.popular ? 'border-[#3B82F6] border-2 shadow-lg' : 'border-border'
                }`}
              >
                <CardHeader className="text-center pb-4">
                  <CardTitle className="text-2xl font-bold mb-2">{plan.name}</CardTitle>
                  <div className="text-[#3B82F6] font-semibold mb-3">{plan.subtitle}</div>
                  <p className="text-sm text-muted-foreground mb-4">
                    {plan.description}
                  </p>
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-center gap-1">
                      <span className="text-sm text-muted-foreground">€</span>
                      <span className="text-5xl font-bold">
                        {plan.price}
                      </span>
                    </div>
                    <div className="text-sm text-muted-foreground">{en.common.vatIncluded}</div>
                  </div>
                </CardHeader>

                <CardContent className="flex-1 pt-6">
                  <ul className="space-y-3">
                    {plan.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <Check className="w-5 h-5 text-[#3B82F6] mt-0.5 flex-shrink-0" />
                        <span className="text-sm text-left">{feature.text}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>

                <CardFooter className="pt-6">
                  <Button
                    variant={plan.popular ? "accent" : "outline"}
                    className="w-full"
                    onClick={() => handleViewDetails(plan)}
                  >
                    <Info className="w-4 h-4 mr-2" />
                    {en.pricing.viewDetails}
                  </Button>
                </CardFooter>
              </Card>
            </motion.div>
          ))}
        </div>

        {/* Detailed Package Dialog */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-2xl font-display">
                {selectedPlan?.detailedInfo.title}
              </DialogTitle>
              <DialogDescription className="text-lg font-semibold text-primary">
                {selectedPlan?.detailedInfo.subtitle}
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-6">
              <div>
                <h4 className="font-semibold text-lg mb-3">{en.pricing.includes}</h4>
                <ul className="space-y-2">
                  {selectedPlan?.detailedInfo.includes.map((item, i) => (
                    <li key={i} className="flex items-start gap-3">
                      <div className="w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center mt-0.5">
                        <Check className="w-3.5 h-3.5 text-primary" />
                      </div>
                      <span className="text-foreground flex-1">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {selectedPlan?.detailedInfo.note && (
                <div className="p-4 rounded-lg bg-muted/50 border border-border">
                  <p className="text-sm text-muted-foreground italic">
                    {selectedPlan.detailedInfo.note}
                  </p>
                </div>
              )}

              <div className="pt-4 border-t">
                <div className="flex items-end justify-between mb-4">
                  <div>
                    <p className="text-sm text-muted-foreground">{en.pricing.price}</p>
                    <div className="flex items-end gap-1">
                      <span className="text-muted-foreground">€</span>
                      <span className="font-display text-3xl font-bold text-foreground">
                        {selectedPlan?.price}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{en.pricing.noHiddenFees}</p>
                  </div>
                  <Button variant="accent" size="lg" onClick={handleChoosePlan}>
                    {en.pricing.choose(selectedPlan?.name ?? "")}
                  </Button>
                </div>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </section>
  );
};

export default PricingSection;
