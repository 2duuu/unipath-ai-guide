import { useEffect, useState } from "react";
import CTASection from "@/components/landing/CTASection";
import { PublicPage } from "@/components/layout/PublicPage";
import { ClaimPackageButton } from "@/components/packages/ClaimPackageButton";
import { PackageLines } from "@/components/packages/PackageLines";
import { ViewPackageDetailsButton } from "@/components/packages/ViewPackageDetailsButton";
import { useCopy } from "@/i18n";
import { PackageTier, PACKAGE_DETAILS } from "@/lib/packages";
import { ROUTES } from "@/lib/routes";
import { isPackageSoon, packageLines } from "@/lib/services";
import { tabToken } from "@/services/tabSignIn";

const Packages = () => {
  const en = useCopy();
  const t = en.packagesPage;
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  useEffect(() => {
    setIsLoggedIn(tabToken() !== null);
  }, []);

  return (
    <PublicPage>
      <section className="aihead">
        <div className="in">
          <h1>{t.titleBefore} <span className="hl">{t.titleHighlight}</span> {t.titleAfter}</h1>
          <p className="under">{t.subtitle}</p>
        </div>
      </section>

      <section className="list">
        <div className="in">
          <h2 className="allp">{t.allPackages}</h2>
          <div className="plans">
            {Object.values(PackageTier).filter((tier) => tier !== PackageTier.FREE).map((tier) => {
              const details = PACKAGE_DETAILS[tier];
              const isPopular = tier === PackageTier.DECISION_CLARITY;
              return (
                <div key={tier} className={`plan ${isPopular ? "popular" : ""}`}>
                  {isPopular && <span className="star">{en.common.popular}</span>}
                  <h3>{details.name}</h3>
                  <p className="about">{en.packages.descriptions[tier]}</p>
                  <div className="price"><b>€{details.price}</b> <span>{en.common.vatIncluded}</span></div>
                  <PackageLines lines={packageLines(en, tier)} />
                  <div className="choose">
                    {isLoggedIn || isPackageSoon(tier) ? (
                      <ClaimPackageButton packageTier={tier} className="btn go" />
                    ) : (
                      <a href={ROUTES.login} className="btn go">{t.logInToGet}</a>
                    )}
                    <ViewPackageDetailsButton packageTier={tier} className="btn quiet" variant="outline" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <CTASection />
    </PublicPage>
  );
};

export default Packages;
