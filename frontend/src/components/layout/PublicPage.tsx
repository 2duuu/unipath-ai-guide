import { useEffect, useRef, type ReactNode } from "react";
import Footer from "@/components/layout/Footer";
import Navbar from "@/components/layout/Navbar";
import "./look.css";

/** A public page in the look of docs/decisions/0039-new-look.md: header, content and footer. What has the class `calm` appears when it is reached. */
export function PublicPage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const parts = ref.current!.querySelectorAll(".calm");
    if (!("IntersectionObserver" in window)) {
      parts.forEach((part) => part.classList.add("on"));
      return;
    }
    const observer = new IntersectionObserver((entries) => entries.forEach(({ isIntersecting, target }) => {
      if (!isIntersecting) return;
      target.classList.add("on");
      observer.unobserve(target);
    }), { threshold: 0.2, rootMargin: "0px 0px -8% 0px" });
    parts.forEach((part) => observer.observe(part));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="look" ref={ref}>{children}</main>
      <Footer />
    </div>
  );
}
