/** "My applications": programs, own dates and what is left. Contracts: docs/decisions/0021-applications-and-deadlines.md and 0022 */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { LockedBox, SignInLink, WithEntries } from '@/components/applications/Account';
import { EstimateCosts } from '@/components/costs/EstimateCosts';
import { Countdown, DateList, DocumentsLink, MonthView, doneId, editId, hasGoogleLink, namesOf } from '@/components/applications/Dates';
import { ApplicationForm, DateForm } from '@/components/applications/Forms';
import { useAuth } from '@/contexts/AuthContext';
import { useNow } from '@/hooks/use-now';
import { useCopy } from '@/i18n';
import { changeDate, deleteApplication, deleteDate, type Failure } from '@/lib/applications';
import { deadlines, isToCome } from '@/lib/deadlines';
import { allDates, documentsOf, isReady } from '@/lib/documents';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import type { Application, ApplicationDate, Entries } from '@/services/applications';
import '@/components/applications/applications.css';

const ADD_APPLICATION = 'add-application';
const ADD_DATE = 'add-date';
const HEADING = 'applications-heading';

type OpenForm = { kind: 'application' } | { kind: 'date'; entry: ApplicationDate | null };

function MyEntries({ entries }: { entries: Entries }) {
  const { can_edit: canEdit, applications, dates, documents, letters, recommendations } = entries;
  const copy = useCopy();
  const t = copy.applications;
  const now = useNow();
  const [form, setForm] = useState<OpenForm | null>(null);
  const [message, setMessage] = useState<{ text: string; failure?: Failure } | null>(null);
  /** The element that gets focus once it is on the page, because the one that had it goes away. */
  const nextFocus = useRef<string | null>(null);
  const isSending = useRef(false);

  useEffect(() => {
    if (!nextFocus.current) return;
    // The entry can be gone, deleted in another tab.
    const element = document.getElementById(nextFocus.current) ?? document.getElementById(HEADING);
    nextFocus.current = null;
    element?.focus();
  });

  const nameOf = namesOf(applications, copy);
  const isEmpty = applications.length + dates.length === 0;
  const all = deadlines(allDates(entries, copy), now);
  const next = all.find(isToCome);

  const open = (next: OpenForm) => {
    setMessage(null);
    setForm(next);
  };
  const close = (focus: string, text?: string) => {
    nextFocus.current = focus;
    setForm(null);
    setMessage(text ? { text } : null);
  };
  /** One change at a time, so that a second click does not send it again. */
  const send = async (request: () => Promise<Failure | null>, focus: string, done: string) => {
    if (isSending.current) return;
    isSending.current = true;
    setMessage(null);
    const failure = await request();
    isSending.current = false;
    if (!failure) nextFocus.current = focus;
    setMessage(failure ? { text: t.failures[failure], failure } : { text: done });
  };
  const setDone = ({ id, application_id, title, date, time, time_zone, note }: ApplicationDate, done: boolean) =>
    void send(() => changeDate(id, { application_id, title, date, time, time_zone, note, done }), doneId(id), t.saved);
  const removeDate = ({ id, title }: ApplicationDate) => {
    if (window.confirm(t.confirmDate(title))) void send(() => deleteDate(id), HEADING, t.deleted);
  };
  const datesOf = (id: number) => dates.filter((date) => date.application_id === id).length;
  const removeApplication = ({ id }: Application) => {
    const question = t.confirmApplication(
      nameOf(id), datesOf(id), documentsOf(documents, id).length, letters?.includes(id) ?? false, recommendations?.includes(id) ?? false,
    );
    if (window.confirm(question)) void send(() => deleteApplication(id), HEADING, t.deleted);
  };

  return (
    <>
      {next && <Countdown deadline={next} nameOf={nameOf} now={now} />}

      {canEdit ? (
        <div className="applications-actions">
          <button type="button" id={ADD_APPLICATION} className="applications-button" disabled={form !== null} onClick={() => open({ kind: 'application' })}>
            {t.addApplication}
          </button>
          <button type="button" id={ADD_DATE} className="applications-button primary" disabled={form !== null} onClick={() => open({ kind: 'date', entry: null })}>
            {t.addDate}
          </button>
        </div>
      ) : (
        <LockedBox>{t.notIncluded}{!isEmpty && ` ${t.keepsEntries}`}</LockedBox>
      )}

      {form?.kind === 'application' && (
        <ApplicationForm onSaved={() => close(ADD_APPLICATION, t.saved)} onCancel={() => close(ADD_APPLICATION)} />
      )}
      {form?.kind === 'date' && (
        <DateForm
          entry={form.entry}
          applications={applications}
          onSaved={() => close(form.entry ? editId(form.entry.id) : ADD_DATE, t.saved)}
          onCancel={() => close(form.entry ? editId(form.entry.id) : ADD_DATE)}
        />
      )}
      <p role="status" className="applications-status">{message && !message.failure ? message.text : ''}</p>
      {message?.failure && (
        <p role="alert" className="applications-alert">
          {message.text} {message.failure === 'signIn' && <SignInLink from="applications">{copy.nav.logIn}</SignInLink>}
        </p>
      )}

      {/* Without the package an empty tracker is not shown. */}
      {(canEdit || !isEmpty) && <div className="applications-columns">
        <div className="applications-main">
          {all.length === 0 && canEdit && <p className="applications-box">{t.empty}</p>}
          {all.some(hasGoogleLink) && <p className="applications-small">{t.googleHint}</p>}
          {all.some((each) => isToCome(each) && each.date.isDocument) && <p className="applications-small">{copy.documents.noGoogle}</p>}
          <DateList
            dates={all}
            nameOf={nameOf}
            actions={{ edit: canEdit ? (entry) => open({ kind: 'date', entry }) : null, isEditing: form !== null, setDone, remove: removeDate }}
          />
          <section aria-labelledby="applications-programs">
            <h2 id="applications-programs">{t.list.title}</h2>
            {applications.length === 0 ? <p>{t.list.none}</p> : (
              <ul className="applications-programs">
                {applications.map((application) => (
                  <li key={application.id}>
                    <div>
                      <strong>{application.program_name}</strong>
                      <p>{application.university_name}</p>
                      <p className="applications-small">{t.list.dates(datesOf(application.id))}</p>
                      <p className="applications-small">
                        {copy.documents.line(documentsOf(documents, application.id).filter(isReady).length, documentsOf(documents, application.id).length)}
                      </p>
                      <p><DocumentsLink applicationId={application.id} name={nameOf(application.id)} /></p>
                      <EstimateCosts program={application.program_name} university={application.university_name} isQuiet />
                    </div>
                    <button
                      type="button"
                      className="applications-quiet"
                      aria-label={t.named(t.delete, nameOf(application.id))}
                      onClick={() => removeApplication(application)}
                    >
                      {t.delete}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <MonthView dates={all} nameOf={nameOf} />
      </div>}
    </>
  );
}

export default function Applications() {
  const { applications: t, nav: { myAccount } } = useCopy();
  const { user, loading } = useAuth();
  const { state } = useLocation();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => setSignInReason(null), []); // an earlier sign-in was not completed
  useEffect(() => {
    if (state?.focusHeading) headingRef.current?.focus();
  }, [state]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="applications">
        {user && <p><Link to={ROUTES.account}><span aria-hidden="true">← </span>{myAccount}</Link></p>}
        <h1 id={HEADING} ref={headingRef} tabIndex={-1}>{t.title}</h1>
        <p>{t.intro}</p>
        {loading ? <p role="status">{t.loading}</p> : user ? (
          <WithEntries key={user.id} from="applications">{(entries) => <MyEntries entries={entries} />}</WithEntries>
        ) : (
          <div className="applications-box">
            <p>{t.signInHint}</p>
            <p><SignInLink from="applications">{t.signIn}</SignInLink></p>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
