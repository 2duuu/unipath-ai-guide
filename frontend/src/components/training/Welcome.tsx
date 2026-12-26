/** What students and parents see first. Contract: "What parents and students see first" in docs/decisions/0029-cv-for-high-school-students.md */
import { Download, PenLine, ShieldCheck } from 'lucide-react';
import { CvPaper } from '@/components/training/CvPaper';
import { getLanguage, useCopy } from '@/i18n';
import { blankEntry, cvView, DEFAULT_LAYOUT } from '@/lib/cv';
import type { CvText, Entry } from '@/services/training';

/** Of the languages in the example. */
const LEVELS = ['native', 'C1'];
const ICONS = [PenLine, ShieldCheck, Download];

export function Facts() {
  const { training: { cv: t } } = useCopy();
  return (
    <ul className="training-facts">
      {t.facts.map((fact, index) => {
        const Icon = ICONS[index];
        return <li key={fact}><Icon aria-hidden="true" /><span>{fact}</span></li>;
      })}
    </ul>
  );
}

/** The CV of an invented student. */
export function ExampleCv() {
  const copy = useCopy();
  const { sample, exampleTitle } = copy.training.cv;
  const filled = (part: CvText, entries: Partial<Entry>[]) => entries.map((entry) => ({ ...blankEntry(part), ...entry }) as Entry);
  const view = cvView({
    contact: { ...blankEntry('contact'), name: sample.name },
    education: filled('education', sample.education),
    projects: filled('projects', sample.projects),
    activities: filled('activities', sample.activities),
    awards: [],
    languages: sample.languages.map((language, index) => ({ language, level: LEVELS[index] })),
    skills: filled('skills', sample.skills),
  }, copy);
  return (
    <section className="training-sample" aria-labelledby="cv-sample">
      <h2 id="cv-sample">{exampleTitle}</h2>
      <CvPaper view={view} language={getLanguage()} layout={DEFAULT_LAYOUT} />
    </section>
  );
}
