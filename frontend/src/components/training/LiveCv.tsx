/** The CV as it is so far, beside the form or in a dialog. Contract: "The CV beside the form" in docs/decisions/0029-cv-for-high-school-students.md */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { CvPaper } from '@/components/training/CvPaper';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useCvPages } from '@/hooks/useCvPages';
import { dictionaries, useCopy, type Language } from '@/i18n';
import { cvView, isEmptyView, keyOf, type CvView } from '@/lib/cv';
import { layoutOf, textsOf, type TrainingState } from '@/lib/training';
import type { CvText } from '@/services/training';

const MARKED_FOR = 1200;

/** What the student sees in each part of the sheet, to find the one that changed. */
const partsOf = ({ name, contact, sections }: CvView): Map<string, string> => new Map([
  [keyOf('contact'), `${name}\n${contact}`],
  ...sections.flatMap(({ id, lines }) => lines.map((line): [string, string] => [keyOf(id, line.entry), JSON.stringify(line)])),
]);

function useChanged(view: CvView): string | null {
  const [changed, setChanged] = useState<string | null>(null);
  const before = useRef(partsOf(view));
  const key = JSON.stringify(view);
  useEffect(() => {
    const parts = partsOf(JSON.parse(key) as CvView);
    const found = [...parts].find(([part, text]) => before.current.get(part) !== text)?.[0];
    before.current = parts;
    if (!found) return;
    setChanged(found);
    const timer = setTimeout(() => setChanged(null), MARKED_FOR);
    return () => clearTimeout(timer);
  }, [key]);
  return changed;
}

function Sheet({ state, titles, onEdit }: { state: TrainingState; titles: Language; onEdit: (section: CvText, entry: number) => void }) {
  const { training: { cv: t } } = useCopy();
  const layout = layoutOf(state);
  const view = useMemo(() => cvView(textsOf(state), dictionaries[titles], layout.order), [state, titles, layout]);
  const pages = useCvPages(view, titles, layout);
  const changed = useChanged(view);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Only the sheet moves, never the page.
    const box = ref.current;
    const part = changed && box?.querySelector<HTMLElement>(`[data-key="${changed}"]`);
    if (!box || !part) return;
    const [outer, inner] = [box.getBoundingClientRect(), part.getBoundingClientRect()];
    if (inner.top < outer.top || inner.bottom > outer.bottom) box.scrollTop += inner.top - outer.top - 40;
  }, [changed]);

  return (
    <>
      {isEmptyView(view) && <p>{t.startsHere}</p>}
      <div className="training-live-paper" ref={ref}>
        <CvPaper view={view} language={titles} layout={layout} changed={changed} onEdit={onEdit} />
      </div>
      {pages !== null && !isEmptyView(view) && <p className="applications-small">{t.pages(pages)}</p>}
    </>
  );
}

type Props = Parameters<typeof Sheet>[0];

export function LiveCv(props: Props) {
  const { training: { cv: t } } = useCopy();
  return (
    <section className="training-live" aria-labelledby="cv-live">
      <h2 id="cv-live">{t.soFar}</h2>
      <Sheet {...props} />
    </section>
  );
}

/** For small screens. */
export function LiveCvDialog({ onEdit, ...props }: Props) {
  const { training: { cv: t } } = useCopy();
  const [isOpen, setIsOpen] = useState(false);
  const isEditing = useRef(false);
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <button type="button" className="applications-button training-show"><Eye aria-hidden="true" />{t.show}</button>
      </DialogTrigger>
      <DialogContent
        className="track-dialog training-dialog"
        onCloseAutoFocus={(event) => {
          if (isEditing.current) event.preventDefault(); // the focus is in the form
          isEditing.current = false;
        }}
      >
        <DialogTitle>{t.soFar}</DialogTitle>
        <DialogDescription className="sr-only">{t.startsHere}</DialogDescription>
        <Sheet
          {...props}
          onEdit={(section, entry) => {
            isEditing.current = true;
            setIsOpen(false);
            onEdit(section, entry);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
