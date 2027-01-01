import { useState, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import { Menu, X, GraduationCap, Package, Crown, Lock, Check, ChevronDown, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { getPackageInfo } from "@/services/packages";
import { PackageInfo, PackageTier } from "@/lib/packages";
import { SERVICES, isLocked, packageName, serviceName, type Service } from "@/lib/services";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCopy } from "@/i18n";
import { Profile } from "@/components/applications/Reminders";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { ROUTES } from "@/lib/routes";

/** What an entry of either menu shows for a service: its state as an icon and in words. */
const ServiceEntry = ({ service, tier }: { service: Service; tier: PackageTier }) => {
  const en = useCopy();
  const locked = isLocked(service, tier);
  const [Icon, color, note] =
    service.path === null ? [Clock, "text-slate-600 group-focus:text-accent-foreground", en.services.soon]
    : locked ? [Lock, "text-slate-600 group-focus:text-accent-foreground", packageName(en, service.package)]
    : [Check, "text-green-600", null];
  return (
    <>
      <Icon aria-hidden="true" className={`w-4 h-4 shrink-0 ${color}`} />
      {/* The package goes below the name if there is no room beside it. */}
      <span className="flex flex-1 flex-wrap items-center justify-between gap-x-2">
        <span className={`text-sm ${note ? "text-slate-600 group-focus:text-accent-foreground" : ""}`}>{serviceName(en, service.id)}</span>{" "}
        {note && <span className="text-xs text-slate-600 group-focus:text-accent-foreground">{note}</span>}
      </span>
    </>
  );
};

const Navbar = () => {
  const en = useCopy();
  /** A locked service says which package it is in. */
  const lockedLabel = (service: Service, tier: PackageTier) =>
    isLocked(service, tier) ? en.services.includedIn(serviceName(en, service.id), packageName(en, service.package)) : undefined;

  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const { isAuthenticated } = useAuth();
  const navLinks = [
    { href: ROUTES.home, label: en.nav.home },
    { href: ROUTES.howItWorks, label: en.nav.howItWorks },
    { href: ROUTES.packages, label: en.nav.packages },
    { href: ROUTES.universities, label: en.nav.universities },
    { href: ROUTES.contact, label: en.nav.contact },
  ];
  // Signed in, the header has more in it, so small laptops get the menu too.
  const wideOnly = isAuthenticated ? "hidden xl:flex" : "hidden lg:flex";
  const narrowOnly = isAuthenticated ? "xl:hidden" : "lg:hidden";
  const [packageInfo, setPackageInfo] = useState<PackageInfo | null>(null);

  /** A link to the open page scrolls to the top. A reload would drop quiz results and comparisons. */
  const scrollOnSamePage = (e: React.MouseEvent) => {
    const link = (e.target as Element).closest('a');
    const opensNewTab = e.ctrlKey || e.metaKey || e.shiftKey;
    if (link?.pathname === location.pathname && !opensNewTab) window.scrollTo(0, 0);
  };

  useEffect(() => {
    const fetchPackageInfo = async () => {
      if (isAuthenticated) {
        try {
          const info = await getPackageInfo();
          setPackageInfo(info);
        } catch (err) {
          console.error('Error fetching package info:', err);
          // Set free tier as default
          setPackageInfo({
            package_tier: PackageTier.FREE,
            purchased_at: null,
            expires_at: null,
            features: []
          });
        }
      }
    };

    fetchPackageInfo();

    // Listen for package update events
    const handlePackageUpdate = () => {
      fetchPackageInfo();
    };

    window.addEventListener('packageUpdated', handlePackageUpdate);

    return () => {
      window.removeEventListener('packageUpdated', handlePackageUpdate);
    };
  }, [isAuthenticated]);

  const getPackageIcon = (tier: PackageTier) => {
    if (tier === PackageTier.FREE) return <Package className="w-4 h-4" />;
    return <Crown className="w-4 h-4" />;
  };

  const getPackageColor = (tier: PackageTier) => {
    switch (tier) {
      case PackageTier.FREE:
        return "bg-gray-500/10 text-gray-600 hover:bg-gray-500/20";
      case PackageTier.DECISION_CLARITY:
        return "bg-blue-500/10 text-blue-600 hover:bg-blue-500/20";
      case PackageTier.APPLICATION_PREP:
        return "bg-purple-500/10 text-purple-600 hover:bg-purple-500/20";
      case PackageTier.GUIDED_SUPPORT:
        return "bg-amber-500/10 text-amber-600 hover:bg-amber-500/20";
      default:
        return "bg-gray-500/10 text-gray-600 hover:bg-gray-500/20";
    }
  };

  const isOpenPage = (href: string) => (href === location.pathname ? ("page" as const) : undefined);
  const openPage = "aria-[current=page]:bg-[#e3f0fd] aria-[current=page]:text-[#1261b0]";
  const quizColors = "bg-[#f9c423] text-[#352700] hover:bg-[#ffd34a] shadow-none";
  const logInColors = "border-[#a9cdf1] text-[#1261b0] hover:bg-[#e3f0fd] hover:text-[#1261b0]";

  return (
    <MotionConfig reducedMotion="user">
    <motion.nav
      onClick={scrollOnSamePage}
      initial={{ y: -100 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="fixed top-0 left-0 right-0 z-50 glass border-b border-border/50"
    >
      <div className="mx-auto max-w-[1312px] px-4">
        <div className="flex items-center justify-between h-16 md:h-20">
          {/* Logo */}
          <Link to={ROUTES.home} className="flex items-center gap-2 group">
            <motion.div 
              className="w-10 h-10 rounded-xl bg-gradient-primary flex items-center justify-center shadow-md group-hover:shadow-glow transition-shadow duration-300"
              whileHover={{ rotate: [0, -5, 5, -5, 5, 0] }}
              transition={{ duration: 0.5 }}
            >
              <GraduationCap className="w-6 h-6 text-primary-foreground" />
            </motion.div>
            <span className="font-display font-bold text-xl text-foreground">
              Uni<span className="text-primary">Hub</span>
            </span>
          </Link>

          {/* Desktop Navigation */}
          <div className={`${wideOnly} items-center gap-1`}>
            {navLinks.map((link) => (
              <Link
                key={link.href}
                to={link.href}
                aria-current={isOpenPage(link.href)}
                className={`${isAuthenticated ? "px-2" : "px-2 xl:px-3.5"} py-2 whitespace-nowrap text-sm font-medium text-foreground/80 hover:text-[#1261b0] transition-colors rounded-lg hover:bg-[#e3f0fd] ${openPage}`}
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1 xl:gap-2">
          {/* CTA Buttons */}
          <div className={`${wideOnly} items-center gap-2`}>
            <Button asChild size="sm" className={quizColors}>
              <Link to={ROUTES.quiz}>{en.nav.startQuiz}</Link>
            </Button>
            <LanguageSwitcher />
            {isAuthenticated ? packageInfo && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className={`gap-2 ${getPackageColor(packageInfo.package_tier)}`}
                  >
                    {getPackageIcon(packageInfo.package_tier)}
                    {packageName(en, packageInfo.package_tier)}
                    <ChevronDown className="w-4 h-4 ml-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-80">
                  <DropdownMenuLabel className="flex items-center justify-between">
                    <span>{en.nav.packageBenefits}</span>
                    {packageInfo.package_tier === PackageTier.FREE && (
                      <span className="text-xs font-normal text-muted-foreground">{en.nav.freePlan}</span>
                    )}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {SERVICES.map((service) =>
                    service.path === null ? (
                      <DropdownMenuItem key={service.id} disabled className="gap-3 py-2.5 data-[disabled]:opacity-100">
                        <ServiceEntry service={service} tier={packageInfo.package_tier} />
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem key={service.id} asChild className="group gap-3 py-2.5 cursor-pointer">
                        <Link to={service.path} aria-label={lockedLabel(service, packageInfo.package_tier)}>
                          <ServiceEntry service={service} tier={packageInfo.package_tier} />
                        </Link>
                      </DropdownMenuItem>
                    ),
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to={ROUTES.packages} className="w-full cursor-pointer text-primary font-medium">
                      {packageInfo.package_tier === PackageTier.FREE ? en.common.upgradeToPremium : en.common.seeAllPackages}
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button asChild variant="outline" size="sm" className={logInColors}>
                <Link to={ROUTES.login}>{en.nav.logIn}</Link>
              </Button>
            )}
          </div>

          <Profile onFollow={() => setIsOpen(false)} />

          {/* Mobile Menu Button */}
          <button
            onClick={() => setIsOpen(!isOpen)}
            aria-label={en.nav.toggleMenu}
            aria-expanded={isOpen}
            className={`${narrowOnly} p-2 text-foreground hover:bg-primary/5 rounded-lg transition-colors`}
          >
            {isOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className={`${narrowOnly} glass border-t border-border/50`}
          >
            {/* As tall as the screen allows below the header (4rem and borders), then it scrolls. */}
            <div className="container mx-auto px-4 py-4 space-y-2 max-h-[calc(100dvh-4.25rem)] overflow-y-auto overscroll-contain">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={() => setIsOpen(false)}
                  aria-current={isOpenPage(link.href)}
                  className={`block px-4 py-3 text-foreground/80 hover:text-[#1261b0] hover:bg-[#e3f0fd] rounded-lg transition-colors ${openPage}`}
                >
                  {link.label}
                </Link>
              ))}
              <div className="flex flex-col gap-2 pt-4 border-t border-border/50">
                <Button asChild className={quizColors}>
                  <Link to={ROUTES.quiz} onClick={() => setIsOpen(false)}>{en.nav.startQuiz}</Link>
                </Button>
                <div className="px-4 py-1">
                  <LanguageSwitcher className="h-10" />
                </div>
                {isAuthenticated ? (
                  <>
                    {packageInfo && (
                      <Button asChild variant="ghost" className={getPackageColor(packageInfo.package_tier)}>
                        <Link to={ROUTES.packages} onClick={() => setIsOpen(false)}>
                          {getPackageIcon(packageInfo.package_tier)}
                          {packageName(en, packageInfo.package_tier)}
                        </Link>
                      </Button>
                    )}
                    {packageInfo && (
                      <div className="space-y-1">
                        {SERVICES.map((service) =>
                          service.path === null ? (
                            <div key={service.id} className="flex items-center gap-2 px-2 sm:px-4 py-2">
                              <ServiceEntry service={service} tier={packageInfo.package_tier} />
                            </div>
                          ) : (
                            <Link
                              key={service.id}
                              to={service.path}
                              onClick={() => setIsOpen(false)}
                              aria-label={lockedLabel(service, packageInfo.package_tier)}
                              className="flex items-center gap-2 px-2 sm:px-4 py-2 hover:bg-primary/5 rounded-lg transition-colors"
                            >
                              <ServiceEntry service={service} tier={packageInfo.package_tier} />
                            </Link>
                          ),
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <Button asChild variant="outline" className={logInColors}>
                    <Link to={ROUTES.login} onClick={() => setIsOpen(false)}>{en.nav.logIn}</Link>
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.nav>
    </MotionConfig>
  );
};

export default Navbar;
