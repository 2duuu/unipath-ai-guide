import AISection from "@/components/landing/AISection";
import CTASection from "@/components/landing/CTASection";
import ExampleSection from "@/components/landing/ExampleSection";
import HeroSection from "@/components/landing/HeroSection";
import LastSection from "@/components/landing/LastSection";
import ParentsSection from "@/components/landing/ParentsSection";
import PathSection from "@/components/landing/PathSection";
import ServicesSection from "@/components/landing/ServicesSection";
import { PublicPage } from "@/components/layout/PublicPage";
import "@/components/landing/landing.css";

const Index = () => (
  <PublicPage>
    <HeroSection />
    <ServicesSection />
    <AISection />
    <PathSection />
    <ExampleSection />
    <ParentsSection />
    <LastSection />
    <CTASection />
  </PublicPage>
);

export default Index;
