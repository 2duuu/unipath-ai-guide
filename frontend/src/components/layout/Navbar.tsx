import { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Columns3, FileText, Menu, X, GraduationCap, User, Package, Crown, Lock, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { getPackageInfo } from "@/services/packages";
import { PackageInfo, PackageTier, PACKAGE_DETAILS, PackageFeature, hasFeature } from "@/lib/packages";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCopy } from "@/i18n";
import { Reminders } from "@/components/applications/Reminders";
import { LanguageSwitcher } from "@/components/layout/LanguageSwitcher";
import { ROUTES } from "@/lib/routes";

const ALL_FEATURES = Object.values(PackageFeature);

const Navbar = () => {
  const en = useCopy();
  const FEATURE_LABELS = en.packageFeatures;

  const navigate = useNavigate();
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const { isAuthenticated, user } = useAuth();
  const navLinks = [
    { href: ROUTES.home, label: en.nav.home },
    { href: ROUTES.howItWorks, label: en.nav.howItWorks },
    { href: ROUTES.packages, label: en.nav.packages },
    { href: ROUTES.universities, label: en.nav.universities },
    ...(isAuthenticated ? [{ href: ROUTES.applications, label: en.applications.title }] : []),
    { href: ROUTES.contact, label: en.nav.contact },
  ];
  // Signed in, the header has more in it, so tablets and small laptops get the menu.
  const wideOnly = isAuthenticated ? "hidden xl:flex" : "hidden md:flex";
  const narrowOnly = isAuthenticated ? "xl:hidden" : "md:hidden";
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

  const handleFeatureClick = (feature: PackageFeature, isLocked: boolean) => {
    if (isLocked) {
      navigate(ROUTES.packages);
    } else {
      // Navigate to specific feature pages when unlocked
      switch (feature) {
        case PackageFeature.BASIC_QUIZ:
          navigate(ROUTES.quiz);
          break;
        case PackageFeature.UNIVERSITY_RECOMMENDATIONS:
          navigate(ROUTES.universities);
          break;
        case PackageFeature.COMPARISON_EXPORT:
          navigate(ROUTES.compare);
          break;
        case PackageFeature.DEADLINE_TIMELINE:
          navigate(ROUTES.applications);
          break;
        case PackageFeature.DOCUMENT_CHECKS:
          navigate(ROUTES.documents);
          break;
        default:
          navigate(ROUTES.packages);
      }
    }
  };

  return (
    <motion.nav
      onClick={scrollOnSamePage}
      initial={{ y: -100 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="fixed top-0 left-0 right-0 z-50 glass border-b border-border/50"
    >
      <div className="container mx-auto px-4">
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
                className="px-2 2xl:px-4 py-2 text-sm font-medium text-foreground/80 hover:text-primary transition-colors rounded-lg hover:bg-primary/5"
              >
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-1 xl:gap-2">
          {/* CTA Buttons */}
          <div className={`${wideOnly} items-center gap-2 2xl:gap-3`}>
            <LanguageSwitcher />
            {isAuthenticated ? (
              <>
                {packageInfo && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        className={`gap-2 ${getPackageColor(packageInfo.package_tier)}`}
                      >
                        {getPackageIcon(packageInfo.package_tier)}
                        {packageInfo.package_tier === PackageTier.FREE ? en.common.free : PACKAGE_DETAILS[packageInfo.package_tier]?.name || en.common.free}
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
                      <DropdownMenuItem asChild>
                        <Link to={ROUTES.compare} className="flex items-start gap-3 py-3 cursor-pointer">
                          <Columns3 aria-hidden="true" className="w-4 h-4 mt-0.5 text-primary" />
                          <span className="text-sm flex-1">{en.nav.comparePrograms}</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to={ROUTES.documents} className="flex items-start gap-3 py-3 cursor-pointer">
                          <FileText aria-hidden="true" className="w-4 h-4 mt-0.5 text-primary" />
                          <span className="text-sm flex-1">{en.documents.title}</span>
                        </Link>
                      </DropdownMenuItem>
                      <div className="max-h-[400px] overflow-y-auto">
                        {ALL_FEATURES.map((feature) => {
                          const isUnlocked = hasFeature(packageInfo, feature);
                          return (
                            <DropdownMenuItem
                              key={feature}
                              onClick={() => handleFeatureClick(feature, !isUnlocked)}
                              className="flex items-start gap-3 py-3 cursor-pointer"
                            >
                              <div className="mt-0.5">
                                {isUnlocked ? (
                                  <Check className="w-4 h-4 text-green-600" />
                                ) : (
                                  <Lock className="w-4 h-4 text-muted-foreground" />
                                )}
                              </div>
                              <span className={`text-sm flex-1 ${!isUnlocked ? 'text-muted-foreground' : ''}`}>
                                {FEATURE_LABELS[feature]}
                              </span>
                            </DropdownMenuItem>
                          );
                        })}
                      </div>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link to={ROUTES.packages} className="w-full cursor-pointer text-primary font-medium">
                          {packageInfo.package_tier === PackageTier.FREE ? en.common.upgradeToPremium : en.common.seeAllPackages}
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <Link to={ROUTES.account}>
                  <Button variant="ghost" size="sm" className="gap-2">
                    <User className="w-4 h-4" />
                    <span className="max-w-20 2xl:max-w-32 truncate">{user?.username || en.nav.myAccount}</span>
                  </Button>
                </Link>
                <Link to={ROUTES.quiz}>
                  <Button variant="default" size="sm">
                    {en.nav.startQuiz}
                  </Button>
                </Link>
              </>
            ) : (
              <>
                <Link to={ROUTES.login}>
                  <Button variant="outline" size="sm">
                    {en.nav.logIn}
                  </Button>
                </Link>
                <Link to={ROUTES.quiz}>
                  <Button variant="default" size="sm">
                    {en.nav.startQuiz}
                  </Button>
                </Link>
              </>
            )}
          </div>

          <Reminders />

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
              <div className="px-4 py-2">
                <LanguageSwitcher />
              </div>
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={() => setIsOpen(false)}
                  className="block px-4 py-3 text-foreground/80 hover:text-primary hover:bg-primary/5 rounded-lg transition-colors"
                >
                  {link.label}
                </Link>
              ))}
              <div className="pt-4 space-y-2 border-t border-border/50">
                {isAuthenticated ? (
                  <>
                    {packageInfo && (
                      <Link to={ROUTES.packages} onClick={() => setIsOpen(false)}>
                        <Button 
                          variant="ghost" 
                          className={`w-full gap-2 ${getPackageColor(packageInfo.package_tier)}`}
                        >
                          {getPackageIcon(packageInfo.package_tier)}
                          {packageInfo.package_tier === PackageTier.FREE ? en.common.free : PACKAGE_DETAILS[packageInfo.package_tier]?.name || en.common.free}
                        </Button>
                      </Link>
                    )}
                    <Link to={ROUTES.compare} onClick={() => setIsOpen(false)}>
                      <Button variant="outline" className="w-full gap-2">
                        <Columns3 aria-hidden="true" className="w-4 h-4" />
                        {en.nav.comparePrograms}
                      </Button>
                    </Link>
                    <Link to={ROUTES.documents} onClick={() => setIsOpen(false)}>
                      <Button variant="outline" className="w-full gap-2">
                        <FileText aria-hidden="true" className="w-4 h-4" />
                        {en.documents.title}
                      </Button>
                    </Link>
                    <Link to={ROUTES.account} onClick={() => setIsOpen(false)}>
                      <Button variant="outline" className="w-full gap-2">
                        <User className="w-4 h-4" />
                        {en.nav.myAccount}
                      </Button>
                    </Link>
                    <Link to={ROUTES.quiz} onClick={() => setIsOpen(false)}>
                      <Button variant="default" className="w-full">
                        {en.nav.startQuiz}
                      </Button>
                    </Link>
                  </>
                ) : (
                  <>
                    <Link to={ROUTES.login} onClick={() => setIsOpen(false)}>
                      <Button variant="outline" className="w-full">
                        {en.nav.logIn}
                      </Button>
                    </Link>
                    <Link to={ROUTES.quiz} onClick={() => setIsOpen(false)}>
                      <Button variant="default" className="w-full">
                        {en.nav.startQuiz}
                      </Button>
                    </Link>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.nav>
  );
};

export default Navbar;
