import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import ScrollToTop from "@/components/layout/ScrollToTop";
import ServerStatus from "@/components/layout/ServerStatus";
import Index from "./pages/Index";
import HowItWorks from "./pages/HowItWorks";
import Quiz from "./pages/Quiz";
import Packages from "./pages/Packages";
import Faculties from "./pages/Faculties";
import Compare from "./pages/Compare";
import Contact from "./pages/Contact";
import Account from "./pages/Account";
import Applications from "./pages/Applications";
import Documents from "./pages/Documents";
import Training from "./pages/Training";
import Costs from "./pages/Costs";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import PackageCheckout from "./pages/PackageCheckout";
import NotFound from "./pages/NotFound";
import { ROUTES, LEGACY_REDIRECTS } from "@/lib/routes";

const queryClient = new QueryClient();

/** Redirect an old Romanian path to its English equivalent, keeping the query string. */
const LegacyRedirect = ({ to }: { to: string }) => {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          <Route path={ROUTES.home} element={<Index />} />
          <Route path={ROUTES.howItWorks} element={<HowItWorks />} />
          <Route path={ROUTES.quiz} element={<Quiz />} />
          <Route path={ROUTES.packages} element={<Packages />} />
          <Route path={ROUTES.checkout} element={<PackageCheckout />} />
          <Route path={ROUTES.universities} element={<Faculties />} />
          <Route path={ROUTES.compare} element={<Compare />} />
          <Route path={ROUTES.contact} element={<Contact />} />
          <Route path={ROUTES.account} element={<Account />} />
          <Route path={ROUTES.applications} element={<Applications />} />
          <Route path={ROUTES.documents} element={<Documents />} />
          <Route path={ROUTES.training} element={<Training />} />
          <Route path={ROUTES.cv} element={<Training page="cv" />} />
          <Route path={ROUTES.letter} element={<Training page="letter" />} />
          <Route path={ROUTES.recommendation} element={<Training page="recommendation" />} />
          <Route path={ROUTES.costs} element={<Costs />} />
          <Route path={ROUTES.login} element={<Login />} />
          <Route path={ROUTES.signup} element={<Signup />} />
          {LEGACY_REDIRECTS.map(({ from, to }) => (
            <Route key={from} path={from} element={<LegacyRedirect to={to} />} />
          ))}
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        <ServerStatus />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
