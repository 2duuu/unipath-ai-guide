import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import CTASection from "@/components/landing/CTASection";
import { PublicPage } from "@/components/layout/PublicPage";
import { ClaimPackageButton } from "@/components/packages/ClaimPackageButton";
import { PackageLines } from "@/components/packages/PackageLines";
import { ViewPackageDetailsButton } from "@/components/packages/ViewPackageDetailsButton";
import { useCopy } from "@/i18n";
import { PackageTier, PACKAGE_DETAILS } from "@/lib/packages";
import { ROUTES } from "@/lib/routes";
import { isPackageSoon, packageLines, packageName } from "@/lib/services";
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
            {Object.values(PackageTier).map((tier) => {
              const details = PACKAGE_DETAILS[tier];
              return (
                <div key={tier} className="plan">
                  <h3>{packageName(en, tier)}</h3>
                  <p className="about">{en.packages.descriptions[tier]}</p>
                  <div className="price"><b>€{details.price}</b> {tier !== PackageTier.FREE && <span>{en.common.vatIncluded}</span>}</div>
                  <PackageLines lines={packageLines(en, tier)} />
                  <div className="choose">
                    {isLoggedIn || isPackageSoon(tier) ? (
                      <ClaimPackageButton packageTier={tier} className="btn go" />
                    ) : tier === PackageTier.FREE ? (
                      <Link to={ROUTES.quiz} className="btn go">{en.hero.startQuiz}</Link>
                    ) : (
                      <a href={ROUTES.login} className="btn go">{t.logInToGet}</a>
                    )}
                    {tier !== PackageTier.FREE && <ViewPackageDetailsButton packageTier={tier} className="btn quiet" variant="outline" />}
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
