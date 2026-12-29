/** The list to choose the application of a letter or a request from. Contracts: docs/decisions/0033-motivation-letter.md and 0034 */
import { Link } from 'react-router-dom';
import { LetterProgress } from '@/components/training/LetterProgress';
import { useCopy } from '@/i18n';
import { nameOfProgram } from '@/lib/letter';
import { ROUTES } from '@/lib/routes';
import type { Application } from '@/services/applications';

export function ApplicationChoice({ canEdit, applications, texts: t, path, progressOf }: {
  canEdit: boolean;
  applications: Application[];
  texts: { choose: string; noApplications: string };
  /** Of the page that opens one. */
  path: string;
  /** Which parts are written, and the same in words. */
  progressOf: (application: number) => { written: boolean[]; text: string };
}) {
  const { applications: a } = useCopy();
  if (!applications.length) {
    return canEdit && (
      <div className="applications-box">
        <p>{t.noApplications}</p>
        <p><Link to={ROUTES.applications}>{a.title}</Link></p>
      </div>
    );
  }
  return (
    <>
      <p>{t.choose}</p>
      <ul className="letter-list">
        {applications.map((each) => {
          const { written, text } = progressOf(each.id);
          return (
            <li key={each.id} className="training-card">
              <LetterProgress written={written} />
              <div>
                <h2><Link to={path} state={{ application: each.id, focusHeading: true }}>{nameOfProgram(each)}</Link></h2>
                <p className="training-card-state">{text}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
