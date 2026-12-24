/** "My applications": programs, own dates and what is left. Contracts: docs/decisions/0021-applications-and-deadlines.md and 0022 */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { Countdown, DateList, MonthView, doneId, editId, namesOf } from '@/components/applications/Dates';
import { ApplicationForm, DateForm } from '@/components/applications/Forms';
import { useAuth } from '@/contexts/AuthContext';
import { useApplications } from '@/hooks/use-applications';
import { useNow } from '@/hooks/use-now';
import { useCopy } from '@/i18n';
import { changeDate, deleteApplication, deleteDate, loadApplications, useApplicationsState, type Failure } from '@/lib/applications';
import { calendarFile, isToCome } from '@/lib/calendarFile';
import { deadlines } from '@/lib/deadlines';
import { download } from '@/lib/download';
import { setSignInReason } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import type { Application, ApplicationDate, Entries } from '@/services/applications';
import '@/components/applications/applications.css';

const ADD_APPLICATION = 'add-application';
const ADD_DATE = 'add-date';
const HEADING = 'applications-heading';

type OpenForm = { kind: 'application' } | { kind: 'date'; entry: ApplicationDate | null };

function SignInLink({ children }: { children: string }) {
  return <Link to={ROUTES.login} onClick={() => setSignInReason('applications')}>{children}</Link>;
}

function MyEntries({ entries: { can_edit: canEdit, applications, dates, reminder_days: savedDays } }: { entries: Entries }) {
  const copy = useCopy();
  const t = copy.applications;
  const now = useNow();
  const reminderDays = useApplicationsState().chosenDays ?? savedDays;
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
  const all = deadlines(dates, now);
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
  const downloadCalendar = () => {
    const moment = Date.now(); // a date can be over since the page was last renewed
    const toCome = deadlines(dates, moment).filter(isToCome);
    if (toCome.length) download(calendarFile(toCome, nameOf, reminderDays, moment, copy), 'unihub-dates.ics');
  };
  const datesOf = (id: number) => dates.filter((date) => date.application_id === id).length;
  const removeApplication = ({ id }: Application) => {
    if (window.confirm(t.confirmApplication(nameOf(id), datesOf(id)))) void send(() => deleteApplication(id), HEADING, t.deleted);
  };

  return (
    <>
      {next && <Countdown deadline={next} nameOf={nameOf} />}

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
        <div className="applications-box">
          <p>{t.notIncluded}{applications.length + dates.length > 0 && ` ${t.keepsEntries}`}</p>
          <p><Link to={ROUTES.packages}>{t.seePackages}</Link></p>
        </div>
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
          {message.text} {message.failure === 'signIn' && <SignInLink>{copy.nav.logIn}</SignInLink>}
        </p>
      )}

      <div className="applications-columns">
        <div className="applications-main">
          {all.length === 0 && canEdit && <p className="applications-box">{t.empty}</p>}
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
        <div>
          <MonthView dates={all} nameOf={nameOf} />
          {next && (
            <div className="applications-download">
              <button type="button" className="applications-button" onClick={downloadCalendar}>{t.reminders.download}</button>
              <p className="applications-small">{t.reminders.downloadHint}</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Account() {
  const copy = useCopy();
  const t = copy.applications;
  const { entries, failure } = useApplications();
  return (
    <>
      {failure && (
        <div role="alert" className="applications-alert">
          <p>{t.failures.load} {failure === 'signIn' && t.failures.signIn}</p>
          {failure === 'signIn'
            ? <p><SignInLink>{copy.nav.logIn}</SignInLink></p>
            : <button type="button" className="applications-button" onClick={() => void loadApplications()}>{copy.common.tryAgain}</button>}
        </div>
      )}
      {!entries && !failure && <p role="status">{t.loading}</p>}
      {entries && <MyEntries entries={entries} />}
    </>
  );
}

export default function Applications() {
  const t = useCopy().applications;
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
        <h1 id={HEADING} ref={headingRef} tabIndex={-1}>{t.title}</h1>
        <p>{t.intro}</p>
        {loading ? <p role="status">{t.loading}</p> : user ? <Account key={user.id} /> : (
          <div className="applications-box">
            <p>{t.signInHint}</p>
            <p><SignInLink>{t.signIn}</SignInLink></p>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
