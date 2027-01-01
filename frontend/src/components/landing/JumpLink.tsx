import type { MouseEvent, ReactNode } from "react";
import { prefersStill } from "@/lib/motion";

/** A link to a part of this page, which scrolls there smoothly unless the visitor wants less movement. */
export function JumpLink({ to, className, children }: { to: string; className: string; children: ReactNode }) {
  const jump = (event: MouseEvent) => {
    const target = document.getElementById(to);
    if (!target || prefersStill() || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: "smooth" });
    // The keyboard goes on from there too.
    target.focus({ preventScroll: true });
  };
  return <a href={`#${to}`} className={className} onClick={jump}>{children}</a>;
}
