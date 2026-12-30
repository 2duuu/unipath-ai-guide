import { Fragment, useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useNavigate, Link } from "react-router-dom";
import { User, FileText, Calendar, CreditCard, LogOut, Download, ChevronRight, Loader2, Package, Lock, AlertTriangle, Trash2, GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { useAuth } from "@/contexts/AuthContext";
import { getUserQuizResults, getUserQuizAttempts } from "@/services/api";
import { deleteSavedQuiz } from "@/services/savedQuizzes";
import type { SavedQuizAttempt, SavedQuizResult } from "@/types/quiz";
import { ApplicationsLink } from "@/components/applications/ApplicationsLink";
import { ExplanationPanel } from "@/components/llm/ExplanationPanel";
import { PackageInfoCard } from "@/components/packages/PackageInfoCard";
import { getUserInvoices, type Invoice } from "@/services/invoices";
import { getPackageInfo, claimPackage } from "@/services/packages";
import { PackageInfo, PackageTier } from "@/lib/packages";
import { linesBetween } from "@/lib/services";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCopy } from "@/i18n";
import { isEstimateAtRisk } from "@/lib/estimates";
import { isAtRisk } from "@/lib/training";
import { ROUTES } from "@/lib/routes";

/** On a phone a long button grows instead of leaving the screen. */
const WRAPS = "max-sm:h-auto max-sm:min-h-9 max-sm:flex-wrap max-sm:whitespace-normal max-sm:py-2 max-sm:text-center";

const Account = () => {
  const en = useCopy();
  const t = en.account;
  const sidebarItems = [
    { id: "profile", label: t.sidebar.profile, icon: User },
    { id: "package", label: t.sidebar.package, icon: Package },
    { id: "results", label: t.sidebar.results, icon: FileText },
    { id: "appointments", label: t.sidebar.appointments, icon: Calendar },
    { id: "payments", label: t.sidebar.payments, icon: CreditCard },
  ];
  const mockAppointments = t.mockAppointments;

  const [activeSection, setActiveSection] = useState("profile");
  const { user, loading, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [quizResults, setQuizResults] = useState<SavedQuizResult[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<SavedQuizAttempt[]>([]);
  const [loadingQuizResults, setLoadingQuizResults] = useState(false);
  const [deletion, setDeletion] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const resultsTabRef = useRef<HTMLButtonElement>(null);
  const historyTabRef = useRef<HTMLButtonElement>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [packageInfo, setPackageInfo] = useState<PackageInfo | null>(null);
  const [showLockedDialog, setShowLockedDialog] = useState(false);
  const [showRevertDialog, setShowRevertDialog] = useState(false);
  const [isReverting, setIsReverting] = useState(false);
  const { toast } = useToast();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!loading && !isAuthenticated) {
      navigate(ROUTES.login);
    }
  }, [loading, isAuthenticated, navigate]);

  // Fetch quiz results when component mounts
  useEffect(() => {
    if (isAuthenticated && !loading) {
      fetchQuizResults();
      fetchInvoices();
      fetchPackageInfo();
    }
  }, [isAuthenticated, loading]);

  const fetchPackageInfo = async () => {
    try {
      const info = await getPackageInfo();
      setPackageInfo(info);
    } catch (error) {
      console.error('Failed to fetch package info:', error);
      setPackageInfo({
        package_tier: PackageTier.FREE,
        purchased_at: null,
        expires_at: null,
        features: []
      });
    }
  };

  const fetchQuizResults = async () => {
    setLoadingQuizResults(true);
    try {
      const [resultsData, attemptsData] = await Promise.all([
        getUserQuizResults(),
        getUserQuizAttempts()
      ]);
      setQuizResults(resultsData.quiz_results || []);
      setQuizAttempts(attemptsData.quiz_attempts || []);
    } catch (error) {
      console.error('Failed to fetch quiz results:', error);
    } finally {
      setLoadingQuizResults(false);
    }
  };

  const handleDeleteQuiz = async (list: "attempts" | "results", quiz: SavedQuizAttempt | SavedQuizResult) => {
    const note = quiz.quiz_type === "initial" ? "" : ` ${t.comparisonStays}`;
    if (deletion === "busy" || !window.confirm(`${t.confirmDeleteQuiz}${note}`)) return;
    setDeletion("busy");
    try {
      await deleteSavedQuiz(list, quiz.id);
    } catch {
      setDeletion("failed");
      return;
    }
    setDeletion("done");
    // The button goes away, so focus moves to the tab of the list.
    (list === "attempts" ? historyTabRef : resultsTabRef).current?.focus();
    // A quick quiz has a second copy in the other list. The server knows which; this is in case it cannot be asked.
    const isInitial = quiz.quiz_type === "initial";
    const match = "main_match" in quiz ? quiz.main_match : quiz.main_match_field;
    const apart = (created_at: string) => Math.abs(Date.parse(created_at) - Date.parse(quiz.created_at));
    const closest = <T extends { created_at: string }>(quizzes: T[]) =>
      [...quizzes].sort((a, b) => apart(a.created_at) - apart(b.created_at))[0];
    const copyOf = isInitial && (list === "attempts"
      ? closest(quizResults.filter((other) => other.quiz_type === "initial" && other.main_match_field === match))
      : closest(quizAttempts.filter((other) => other.quiz_type === "initial" && other.main_match === match)));
    setQuizAttempts(quizAttempts.filter((other) => other !== quiz && other !== copyOf));
    setQuizResults(quizResults.filter((other) => other !== quiz && other !== copyOf));
    await fetchQuizResults();
  };

  const deleteButton = (list: "attempts" | "results", quiz: SavedQuizAttempt | SavedQuizResult) => (
    <Button
      variant="outline"
      size="sm"
      className="mt-3 gap-2 border-border text-foreground"
      aria-disabled={deletion === "busy"}
      aria-label={t.deleteQuizNamed(t.quizTypeLabel(quiz.quiz_type), en.format.dateTime(quiz.created_at))}
      onClick={() => handleDeleteQuiz(list, quiz)}
    >
      <Trash2 className="w-4 h-4" aria-hidden="true" />
      {t.deleteQuiz}
    </Button>
  );

  const fetchInvoices = async () => {
    setLoadingInvoices(true);
    try {
      const data = await getUserInvoices();
      setInvoices(data.invoices || []);
    } catch (error) {
      console.error('Failed to fetch invoices:', error);
    } finally {
      setLoadingInvoices(false);
    }
  };

  const handleLogout = () => {
    if ((isAtRisk() || isEstimateAtRisk()) && !window.confirm(en.training.leave)) return;
    logout();
    navigate(ROUTES.home);
  };

  const hasActivePackage = packageInfo && packageInfo.package_tier !== PackageTier.FREE;

  const handleDownloadPDF = (attemptId: number) => {
    if (!hasActivePackage) {
      setShowLockedDialog(true);
    } else {
      // TODO: Implement PDF download
      alert(t.pdfComingSoon);
    }
  };

  const handleUpgradeClick = () => {
    setShowLockedDialog(false);
    navigate(ROUTES.packages);
  };

  const handleRevertToFree = async () => {
    setIsReverting(true);
    try {
      await claimPackage(PackageTier.FREE);
      
      // Dispatch event to update navbar
      window.dispatchEvent(new CustomEvent('packageUpdated'));
      
      // Refresh package info
      await fetchPackageInfo();
      setRefreshKey(prev => prev + 1);
      
      toast({
        title: t.packageUpdatedTitle,
        description: t.packageUpdatedText,
      });
      
      setShowRevertDialog(false);
    } catch (error) {
      toast({
        title: en.common.error,
        description: t.revertError,
        variant: 'destructive',
      });
    } finally {
      setIsReverting(false);
    }
  };

  // Show loading spinner while checking auth
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Don't render anything if not authenticated (will redirect)
  if (!isAuthenticated || !user) {
    return null;
  }

  // Get user initials for avatar
  const getInitials = () => {
    if (user.name) {
      return user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
    }
    return user.username.slice(0, 2).toUpperCase();
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      
      <main className="pt-24 pb-16">
        <div className="container mx-auto px-4">
          {/* Header with gradient */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-gradient-primary rounded-2xl p-8 max-sm:p-5 mb-8 text-primary-foreground"
          >
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 shrink-0 rounded-full bg-white/20 flex items-center justify-center text-2xl font-bold">
                {getInitials()}
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-2xl md:text-3xl font-bold [overflow-wrap:anywhere]">{t.greeting(user.name || user.username)}</h1>
                <p className="opacity-90">{t.welcomeBack}</p>
              </div>
            </div>
          </motion.div>

          <div className="grid lg:grid-cols-4 gap-8">
            {/* Sidebar */}
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="min-w-0 lg:col-span-1"
            >
              <Card className="border-border/50 overflow-hidden">
                <CardContent className="p-0">
                  <nav className="space-y-1 p-2">
                    {sidebarItems.map((item) => (
                      <Fragment key={item.id}>
                      <button
                        onClick={() => setActiveSection(item.id)}
                        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-left ${
                          activeSection === item.id
                            ? "bg-primary/10 text-primary font-medium"
                            : "text-foreground/70 hover:bg-muted hover:text-foreground"
                        }`}
                      >
                        <item.icon className="w-5 h-5" />
                        {item.label}
                        {activeSection === item.id && (
                          <ChevronRight className="w-4 h-4 ml-auto" />
                        )}
                      </button>
                      {item.id === "profile" && (
                        <ApplicationsLink
                          className="w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors text-foreground/70 hover:bg-muted hover:text-foreground"
                        >
                          <GraduationCap aria-hidden="true" className="w-5 h-5 shrink-0" />
                        </ApplicationsLink>
                      )}
                      </Fragment>
                    ))}
                    <div className="border-t border-border/50 my-2" />
                    <button 
                      onClick={handleLogout}
                      className="w-full flex items-center gap-3 px-4 py-3 rounded-lg text-destructive hover:bg-destructive/10 transition-colors text-left"
                    >
                      <LogOut className="w-5 h-5" />
                      {t.logOut}
                    </button>
                  </nav>
                </CardContent>
              </Card>
            </motion.div>

            {/* Main Content */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
              className="min-w-0 lg:col-span-3 break-words"
            >
              {activeSection === "profile" && (
                <Card className="border-border/50">
                  <CardContent className="p-0">
                    <Tabs defaultValue="user-info" className="w-full">
                      <TabsList className="w-full justify-start rounded-none border-b bg-transparent p-0 max-sm:h-auto max-sm:items-stretch">
                        <TabsTrigger
                          value="user-info"
                          className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-4 max-sm:flex-1 max-sm:whitespace-normal max-sm:px-2 max-sm:py-3"
                        >
                          {t.tabs.info}
                        </TabsTrigger>
                        <TabsTrigger
                          ref={resultsTabRef}
                          value="ai-results"
                          className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-4 max-sm:flex-1 max-sm:whitespace-normal max-sm:px-2 max-sm:py-3"
                        >
                          {t.tabs.aiResults}
                        </TabsTrigger>
                        <TabsTrigger
                          ref={historyTabRef}
                          value="history"
                          className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent px-6 py-4 max-sm:flex-1 max-sm:whitespace-normal max-sm:px-2 max-sm:py-3"
                        >
                          {t.tabs.history}
                        </TabsTrigger>
                      </TabsList>

                      <p role="status" className={deletion === "done" ? "px-6 pt-4 text-sm text-muted-foreground" : "sr-only"}>
                        {deletion === "done" ? t.quizDeleted : ""}
                      </p>
                      {deletion === "failed" && (
                        <p role="alert" className="mx-6 mt-4 rounded-md border border-amber-600 bg-amber-50 p-3 text-sm text-amber-900">
                          {t.deleteQuizFailed}
                        </p>
                      )}

                      <TabsContent value="user-info" className="p-6 max-sm:p-4">
                        <div className="space-y-6">
                          <div>
                            <h3 className="font-semibold text-lg mb-4">{t.personalInfo}</h3>
                            <div className="space-y-4">
                              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                                <div>
                                  <Label className="text-muted-foreground text-sm">{t.name}</Label>
                                  <p className="font-medium mt-1 [overflow-wrap:anywhere]">{user.name || t.notSet}</p>
                                </div>
                                <div>
                                  <Label className="text-muted-foreground text-sm">{t.username}</Label>
                                  <p className="font-medium mt-1 [overflow-wrap:anywhere]">{user.username}</p>
                                </div>
                              </div>
                              <div>
                                <Label className="text-muted-foreground text-sm">{t.email}</Label>
                                <p className="font-medium mt-1 [overflow-wrap:anywhere]">{user.email}</p>
                              </div>
                              <div>
                                <Label className="text-muted-foreground text-sm">{t.verification}</Label>
                                <div className="mt-1">
                                  {user.is_verified ? (
                                    <Badge className="bg-green-100 text-green-700">{t.verified}</Badge>
                                  ) : (
                                    <Badge variant="secondary">{t.unverified}</Badge>
                                  )}
                                </div>
                              </div>
                              {user.created_at && (
                                <div>
                                  <Label className="text-muted-foreground text-sm">{t.memberSince}</Label>
                                  <p className="font-medium mt-1">
                                    {en.format.date(user.created_at)}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </TabsContent>

                      <TabsContent value="ai-results" className="p-6 max-sm:p-4 space-y-6">
                        {loadingQuizResults ? (
                          <div className="flex justify-center py-8">
                            <Loader2 className="w-8 h-8 animate-spin text-primary" />
                          </div>
                        ) : quizResults.length > 0 ? (
                          quizResults.map((result) => (
                            <div key={result.id} className="space-y-4">
                              <div>
                                <h3 className="font-semibold text-foreground">
                                  {t.quizTypeLabel(result.quiz_type)}
                                </h3>
                                <p className="text-sm text-muted-foreground">
                                  {t.generatedOn(en.format.dateTime(result.created_at))}
                                </p>
                              </div>
                              <Card className="border-border/50">
                                <CardContent className="p-6 max-sm:p-4">
                                  <div className="flex items-start justify-between gap-3 mb-4">
                                    <div>
                                      <h4 className="font-semibold text-lg">{t.mainMatch}</h4>
                                      <p className="text-primary font-bold text-xl max-sm:text-lg mt-1">{result.main_match_field}</p>
                                    </div>
                                    <Badge className="shrink-0 bg-green-100 text-green-700 text-lg px-3 py-1 max-sm:px-2 max-sm:text-sm">
                                      {Math.round(result.compatibility_score)}%
                                    </Badge>
                                  </div>
                                  <p className="text-muted-foreground">{result.description}</p>
                                  {result.matched_universities && result.matched_universities.length > 0 && (
                                    <div className="mt-4">
                                      <p className="font-semibold text-sm mb-2">{t.recommendedUniversities}</p>
                                      <ul className="list-disc list-inside text-sm text-muted-foreground">
                                        {result.matched_universities.map((uni: string, idx: number) => (
                                          <li key={idx}>{uni}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  <Button 
                                    variant={hasActivePackage ? "default" : "secondary"}
                                    className={`mt-4 gap-2 ${WRAPS} ${!hasActivePackage ? 'opacity-60' : ''}`}
                                    onClick={() => handleDownloadPDF(result.id)}
                                  >
                                    {!hasActivePackage && <Lock className="w-4 h-4" />}
                                    {hasActivePackage && <Download className="w-4 h-4" />}
                                    {t.downloadFullReport}
                                    {!hasActivePackage && (
                                      <span className="ml-2 text-xs opacity-75">{en.common.premium}</span>
                                    )}
                                  </Button>
                                  <ExplanationPanel quizResultId={result.id} />
                                  <div>{deleteButton("results", result)}</div>
                                </CardContent>
                              </Card>
                            </div>
                          ))
                        ) : (
                          <div className="text-center py-8">
                            <p className="text-muted-foreground">{t.noQuizCompleted}</p>
                            <Link to={ROUTES.quiz}>
                              <Button className="mt-4">{t.takeQuiz}</Button>
                            </Link>
                          </div>
                        )}
                      </TabsContent>

                      <TabsContent value="history" className="p-6 max-sm:p-4">
                        {loadingQuizResults ? (
                          <div className="flex justify-center py-8">
                            <Loader2 className="w-8 h-8 animate-spin text-primary" />
                          </div>
                        ) : quizAttempts.length > 0 ? (
                          <div className="space-y-4">
                            {quizAttempts.map((attempt) => (
                              <Card key={attempt.id} className="border-border/50">
                                <CardContent className="p-4">
                                  <div className="flex items-center justify-between gap-3 mb-3">
                                    <div>
                                      <p className="font-medium">{t.quizTypeLabel(attempt.quiz_type)}</p>
                                      <p className="text-sm text-muted-foreground">
                                        {en.format.dateTime(attempt.created_at)} • {t.questions(attempt.num_questions)}
                                      </p>
                                    </div>
                                    <div className="text-right">
                                      <Badge className="bg-green-100 text-green-700">
                                        {Math.round(attempt.score_percentage)}%
                                      </Badge>
                                      <p className="text-sm text-muted-foreground mt-1">{attempt.main_match}</p>
                                    </div>
                                  </div>
                                  <Button
                                    variant={hasActivePackage ? "default" : "secondary"}
                                    size="sm"
                                    className={`w-full ${WRAPS} ${!hasActivePackage ? 'opacity-60' : ''}`}
                                    onClick={() => handleDownloadPDF(attempt.id)}
                                  >
                                    {!hasActivePackage && <Lock className="w-4 h-4 mr-2" />}
                                    {hasActivePackage && <Download className="w-4 h-4 mr-2" />}
                                    {t.downloadReport}
                                    {!hasActivePackage && (
                                      <span className="ml-2 text-xs opacity-75">{en.common.premium}</span>
                                    )}
                                  </Button>
                                  {deleteButton("attempts", attempt)}
                                </CardContent>
                              </Card>
                            ))}
                          </div>
                        ) : (
                          <div className="text-center py-8">
                            <p className="text-muted-foreground">{t.noQuizSaved}</p>
                            <Link to={ROUTES.quiz}>
                              <Button className="mt-4">{t.takeAndSaveQuiz}</Button>
                            </Link>
                          </div>
                        )}
                      </TabsContent>
                    </Tabs>
                  </CardContent>
                </Card>
              )}

              {activeSection === "package" && (
                <div className="space-y-6">
                  <Card className="border-border/50">
                    <CardHeader>
                      <CardTitle>{t.myPackage}</CardTitle>
                    </CardHeader>
                    <CardContent className="max-sm:px-4">
                      <PackageInfoCard key={refreshKey} />
                      
                      {packageInfo && packageInfo.package_tier !== PackageTier.FREE && (
                        <div className="mt-6 pt-6 border-t border-border/50">
                          <div className="flex items-start gap-3 p-4 rounded-lg bg-amber-500/10 border border-amber-500/20 mb-4">
                            <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
                            <div className="flex-1">
                              <h4 className="font-semibold text-amber-900 mb-1">{t.revertTitle}</h4>
                              <p className="text-sm text-amber-800">
                                {t.revertText}
                              </p>
                            </div>
                          </div>
                          <Button 
                            variant="outline" 
                            className="w-full border-destructive/50 text-destructive hover:bg-destructive/10"
                            onClick={() => setShowRevertDialog(true)}
                          >
                            {t.cancelPremium}
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                  
                  <Card className="border-border/50">
                    <CardHeader>
                      <CardTitle>{t.updatePackage}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-muted-foreground mb-4">
                        {t.updatePackageText}
                      </p>
                      <Button asChild>
                        <Link to={ROUTES.packages}>{en.common.seeAllPackages}</Link>
                      </Button>
                    </CardContent>
                  </Card>
                </div>
              )}

              {activeSection === "results" && (
                <Card className="border-border/50">
                  <CardHeader>
                    <CardTitle>{t.yourQuizResults}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6 max-sm:px-4">
                    {loadingQuizResults ? (
                      <div className="flex justify-center py-8">
                        <Loader2 className="w-8 h-8 animate-spin text-primary" />
                      </div>
                    ) : quizAttempts.length > 0 ? (
                      (() => {
                        // Show only the most recent quiz attempt
                        const latestAttempt = quizAttempts[0];
                        return (
                          <motion.div
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.1 }}
                          >
                            <Card className="border-border/50 overflow-hidden hover:border-primary/30 transition-all duration-300">
                              <CardContent className="p-6 max-sm:p-4">
                                <div className="flex items-start justify-between gap-3 mb-4">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-muted-foreground mb-1">
                                      {en.format.date(latestAttempt.created_at)}
                                    </p>
                                    <h3 className="text-primary font-bold text-xl max-sm:text-lg mb-2">
                                      {latestAttempt.main_match}
                                    </h3>
                                    <p className="text-muted-foreground text-sm mb-3">
                                      {t.quizTypeLabel(latestAttempt.quiz_type)} • {t.questions(latestAttempt.num_questions)}
                                    </p>
                                  </div>
                                  <Badge className="shrink-0 bg-green-100 text-green-700 text-lg px-4 py-2 max-sm:px-2 max-sm:py-1 max-sm:text-sm font-bold">
                                    {Math.round(latestAttempt.score_percentage)}%
                                  </Badge>
                                </div>
                                
                                <div className="bg-muted/50 rounded-lg p-4 mb-4">
                                  <p className="text-foreground/80 leading-relaxed">
                                    {t.latestResultText}
                                  </p>
                                </div>

                                <div className="flex max-sm:flex-col gap-2">
                                  <Button
                                    variant={hasActivePackage ? "default" : "secondary"}
                                    size="sm"
                                    className={`flex-1 ${WRAPS} ${!hasActivePackage ? 'opacity-60' : ''}`}
                                    onClick={() => handleDownloadPDF(latestAttempt.id)}
                                  >
                                    {!hasActivePackage && <Lock className="w-4 h-4 mr-2" />}
                                    {hasActivePackage && <Download className="w-4 h-4 mr-2" />}
                                    {t.downloadReport}
                                    {!hasActivePackage && (
                                      <span className="ml-2 text-xs opacity-75">{en.common.premium}</span>
                                    )}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    asChild
                                  >
                                    <Link to={ROUTES.quiz}>
                                      <ChevronRight className="w-4 h-4 mr-2" />
                                      {t.retakeTest}
                                    </Link>
                                  </Button>
                                </div>
                              </CardContent>
                            </Card>
                          </motion.div>
                        );
                      })()
                    ) : (
                      <div className="text-center py-12">
                        <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-4">
                          <FileText className="w-8 h-8 text-primary" />
                        </div>
                        <h3 className="font-semibold text-lg mb-2">{t.noQuizYetTitle}</h3>
                        <p className="text-muted-foreground mb-6">
                          {t.noQuizYetText}
                        </p>
                        <Button asChild>
                          <Link to={ROUTES.quiz}>{t.startQuiz}</Link>
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {activeSection === "appointments" && (
                <Card className="border-border/50">
                  <CardHeader>
                    <CardTitle>{t.yourAppointments}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 max-sm:px-4">
                    {mockAppointments.map((appointment) => (
                      <Card key={appointment.id} className="border-border/50">
                        <CardContent className="p-4 flex items-center justify-between max-sm:flex-wrap gap-x-3 gap-y-2">
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center">
                              <Calendar className="w-6 h-6 text-primary" />
                            </div>
                            <div>
                              <p className="font-medium">{appointment.type}</p>
                              <p className="text-sm text-muted-foreground">{t.appointmentAt(appointment.date, appointment.time)}</p>
                            </div>
                          </div>
                          <Badge variant={appointment.confirmed ? "default" : "secondary"} className="max-sm:ml-auto">
                            {appointment.status}
                          </Badge>
                        </CardContent>
                      </Card>
                    ))}
                  </CardContent>
                </Card>
              )}

              {activeSection === "payments" && (
                <Card className="border-border/50">
                  <CardHeader>
                    <CardTitle>{t.paymentsTitle}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 max-sm:px-4">
                    {loadingInvoices ? (
                      <div className="flex justify-center py-8">
                        <Loader2 className="w-8 h-8 animate-spin text-primary" />
                      </div>
                    ) : invoices.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        {t.noInvoices}
                      </div>
                    ) : (
                      invoices.map((invoice) => (
                        <Card key={invoice.id} className="border-border/50">
                          <CardContent className="p-4 flex items-center justify-between max-sm:flex-wrap gap-x-3 gap-y-2">
                            <div className="flex items-center gap-4">
                              <div className="w-12 h-12 shrink-0 rounded-lg bg-accent/10 flex items-center justify-center">
                                <CreditCard className="w-6 h-6 text-accent" />
                              </div>
                              <div>
                                <p className="font-medium">{invoice.package}</p>
                                <p className="text-sm text-muted-foreground">
                                  {invoice.invoice_number} • {en.format.date(invoice.date)}
                                </p>
                              </div>
                            </div>
                            <div className="text-right max-sm:ml-auto">
                              <p className="font-semibold">€{invoice.amount.toFixed(2)}</p>
                              <Badge className="mt-1 bg-green-100 text-green-700">
                                {invoice.status === 'paid' ? t.paid : invoice.status}
                              </Badge>
                            </div>
                          </CardContent>
                        </Card>
                      ))
                    )}
                  </CardContent>
                </Card>
              )}
            </motion.div>
          </div>
        </div>
      </main>

      {/* Locked Feature Dialog */}
      <Dialog open={showLockedDialog} onOpenChange={setShowLockedDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 rounded-full bg-amber-500/10">
              <Lock className="w-6 h-6 text-amber-600" />
            </div>
            <DialogTitle className="text-center">{t.lockedTitle}</DialogTitle>
            <DialogDescription className="text-center pt-2">
              {t.lockedText}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-col gap-2 sm:gap-2">
            <Button onClick={handleUpgradeClick} className="w-full">
              {en.common.upgradeToPremium}
            </Button>
            <Button variant="outline" onClick={() => setShowLockedDialog(false)} className="w-full">
              {en.common.maybeLater}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revert to Free Dialog */}
      <Dialog open={showRevertDialog} onOpenChange={setShowRevertDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 rounded-full bg-destructive/10">
              <AlertTriangle className="w-6 h-6 text-destructive" />
            </div>
            <DialogTitle className="text-center">{t.confirmTitle}</DialogTitle>
            <DialogDescription className="text-center pt-2">
              {t.confirmText}
              <ul className="list-disc text-left mt-3 space-y-1 pl-6">
                {linesBetween(en, PackageTier.FREE, packageInfo?.package_tier ?? PackageTier.FREE).map(({ text, soon }) => (
                  <li key={text}>{text}{soon && ` (${en.services.soon})`}</li>
                ))}
              </ul>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-col gap-2 sm:gap-2">
            <Button 
              variant="destructive" 
              onClick={handleRevertToFree} 
              disabled={isReverting}
              className="w-full"
            >
              {isReverting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {en.common.processing}
                </>
              ) : (
                t.confirmCancel
              )}
            </Button>
            <Button 
              variant="outline" 
              onClick={() => setShowRevertDialog(false)} 
              disabled={isReverting}
              className="w-full"
            >
              {en.common.cancel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default Account;
