import { useEffect, useRef, useState } from 'react';
import type { Language } from '@/i18n';
import { isEmptyView, type CvView } from '@/lib/cv';
import type { Layout } from '@/services/training';

const COUNT_AFTER = 500;

/** How many pages the PDF has. Null while that is not known. */
export function useCvPages(view: CvView, language: Language, layout: Layout): number | null {
  const [pages, setPages] = useState<number | null>(null);
  const key = JSON.stringify([view, language, layout]);
  const delay = useRef(0); // the first time at once, then after the typing
  useEffect(() => {
    const [counted, inLanguage, look] = JSON.parse(key) as [CvView, Language, Layout];
    let isCurrent = true;
    const timer = setTimeout(async () => {
      try {
        const { countPages } = await import('@/lib/cvPdf');
        if (isCurrent) setPages(isEmptyView(counted) ? null : countPages(counted, inLanguage, look));
      } catch {
        if (isCurrent) setPages(null);
      }
    }, delay.current);
    delay.current = COUNT_AFTER;
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [key]);
  return pages;
}
