import { useEffect, useRef, useState } from "react";

/** Whether this much of an element is on the screen. Without IntersectionObserver it never is. */
export function useOnScreen<T extends Element>(threshold = 0) {
  const ref = useRef<T>(null);
  const [isOnScreen, setIsOnScreen] = useState(false);
  useEffect(() => {
    if (!ref.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => setIsOnScreen(entries[entries.length - 1].isIntersecting), { threshold });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [threshold]);
  return [ref, isOnScreen] as const;
}
