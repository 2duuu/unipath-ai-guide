/** The countdown, the list by what is left, and the month view. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { enGB, ro } from 'date-fns/locale';
import { DeadlinePath } from '@/components/applications/DeadlinePath';
import { Stopwatch } from '@/components/applications/Stopwatch';
import { Calendar } from '@/components/ui/calendar';
import { useCopy, useLanguage, type Copy } from '@/i18n';
import { GROUPS, isToCome, leftParts, ownZone, passedShare, pathProgress, whatIsLeft, type Deadline } from '@/lib/deadlines';
import { keyOf } from '@/lib/documents';
import { googleCalendarLink } from '@/lib/googleCalendar';
import { ROUTES } from '@/lib/routes';
import type { Application, ApplicationDate } from '@/services/applications';

/** The program of a date, or "Personal". */
export type NameOf = (applicationId: number | null) => string;
export const namesOf = (applications: Application[], copy: Copy): NameOf => (id) => {
  const found = applications.find((application) => application.id === id);
  return found ? copy.comparison.program(found.program_name, found.university_name) : copy.applications.personal;
};

/** The date as the student entered it and, for a time in another zone, when that is for them. */
function When({ deadline: { date: { date, time, time_zone: zone }, moment } }: { deadline: Deadline }) {
  const copy = useCopy();
  const t = copy.applications;
  const [year, month, day] = date.split('-').map(Number);
  const written = copy.format.date(new Date(year, month - 1, day, 12));
  if (!time) return <p>{written}</p>;
  if (zone === ownZone()) return <p>{t.at(written, time)}</p>;
  const own = moment && `${String(moment.getHours()).padStart(2, '0')}:${String(moment.getMinutes()).padStart(2, '0')}`;
  return (
    <>
      <p>{t.inZone(t.at(written, time), zone.replace(/_/g, ' '))}</p>
      {moment && <p>{t.yourTime(t.at(copy.format.date(moment), own))}</p>}
    </>
  );
}

/** To the checklist of an application. The address does not say which one. */
export function DocumentsLink({ applicationId, name }: { applicationId: number; name: string }) {
  const { applications: t, documents } = useCopy();
  return (
    <Link to={ROUTES.documents} state={{ focusHeading: true, application: applicationId }} aria-label={t.named(documents.open, name)}>
      {documents.open}
    </Link>
  );
}

/** Whether it has a link to Google Calendar. Names of documents never go into an address. */
export const hasGoogleLink = (deadline: Deadline) => isToCome(deadline) && !deadline.date.isDocument;

/** What the student wrote goes to Google only when they follow it. */
function GoogleCalendarLink({ deadline, nameOf }: { deadline: Deadline; nameOf: NameOf }) {
  const copy = useCopy();
  const t = copy.applications;
  if (!hasGoogleLink(deadline)) return null;
  return (
    <a
      className="applications-google"
      href={googleCalendarLink(deadline, nameOf(deadline.date.application_id), copy)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t.named(t.google, deadline.date.title)}
    >
      {t.google}
    </a>
  );
}

export function Countdown({ deadline, nameOf, now }: { deadline: Deadline; nameOf: NameOf; now: number }) {
  const copy = useCopy();
  return (
    <section className="applications-countdown" aria-labelledby="applications-next">
      <Stopwatch key={`stopwatch-${keyOf(deadline.date)}`} part={leftParts(deadline, copy)[0]} ring={passedShare(deadline, now)} />
      <div>
        <h2 id="applications-next">{copy.applications.next}</h2>
        <p className="sr-only">{whatIsLeft(deadline, copy)}</p>
        <p className="applications-countdown-title">{deadline.date.title}</p>
        <p>{nameOf(deadline.date.application_id)}</p>
        <When deadline={deadline} />
        <GoogleCalendarLink deadline={deadline} nameOf={nameOf} />
      </div>
      <DeadlinePath key={keyOf(deadline.date)} progress={pathProgress(deadline, now)} />
    </section>
  );
}

export interface DateActions {
  /** Null when the package does not include changes. */
  edit: ((date: ApplicationDate) => void) | null;
  /** While a form is open, so that nothing typed there is lost. */
  isEditing: boolean;
  setDone: (date: ApplicationDate, done: boolean) => void;
  remove: (date: ApplicationDate) => void;
}
export const editId = (id: number) => `edit-date-${id}`;
export const doneId = (id: number) => `done-date-${id}`;

function Item({ deadline, nameOf, actions }: { deadline: Deadline; nameOf: NameOf; actions: DateActions }) {
  const copy = useCopy();
  const t = copy.applications;
  const { date, group } = deadline;
  return (
    <li className={`applications-date ${group}`}>
      <div className="applications-date-text">
        <h3>{date.title}</h3>
        <p>{nameOf(date.application_id)}</p>
        <When deadline={deadline} />
        {date.note && <p className="applications-note">{date.note}</p>}
        <p className="applications-small">{t.addedByYou}</p>
        {date.isDocument && date.application_id !== null && (
          <p><DocumentsLink applicationId={date.application_id} name={nameOf(date.application_id)} /></p>
        )}
        <GoogleCalendarLink deadline={deadline} nameOf={nameOf} />
      </div>
      <div className="applications-date-side">
        {!date.done && <p className="applications-date-left">{whatIsLeft(deadline, copy)}</p>}
        {actions.edit && !date.isDocument && (
          <label className="applications-done">
            <input
              type="checkbox"
              id={doneId(date.id)}
              checked={date.done}
              aria-label={t.named(t.done, date.title)}
              onChange={(event) => actions.setDone(date, event.target.checked)}
            />
            {t.done}
          </label>
        )}
        {!date.isDocument && <div className="applications-date-buttons">
          {actions.edit && (
            <button
              type="button"
              id={editId(date.id)}
              className="applications-quiet"
              aria-label={t.named(t.edit, date.title)}
              disabled={actions.isEditing}
              onClick={() => actions.edit(date)}
            >
              {t.edit}
            </button>
          )}
          <button type="button" className="applications-quiet" aria-label={t.named(t.delete, date.title)} onClick={() => actions.remove(date)}>
            {t.delete}
          </button>
        </div>}
      </div>
    </li>
  );
}

export function DateList({ dates, nameOf, actions }: { dates: Deadline[]; nameOf: NameOf; actions: DateActions }) {
  const t = useCopy().applications;
  return (
    <>
      {GROUPS.map((group) => {
        const items = dates.filter((each) => each.group === group);
        if (!items.length) return null;
        return (
          <section key={group} aria-labelledby={`applications-${group}`}>
            <h2 id={`applications-${group}`}>{t.groups[group]}</h2>
            <ul className="applications-dates">
              {items.map((each) => <Item key={keyOf(each.date)} deadline={each} nameOf={nameOf} actions={actions} />)}
            </ul>
          </section>
        );
      })}
    </>
  );
}

const LOCALES = { en: enGB, ro };

export function MonthView({ dates, nameOf }: { dates: Deadline[]; nameOf: NameOf }) {
  const copy = useCopy();
  const t = copy.applications.calendar;
  const [month, setMonth] = useState(() => new Date());
  const [chosen, setChosen] = useState<Date | null>(null);
  const on = (day: Date) => dates.filter((each) => each.day.toDateString() === day.toDateString());
  const listed = chosen ? on(chosen) : [];
  const fullDay = (day: Date) =>
    day.toLocaleDateString(copy.meta.locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <section className="applications-calendar" aria-labelledby="applications-calendar">
      <div className="applications-calendar-title">
        <h2 id="applications-calendar">{t.title}</h2>
        <button type="button" className="applications-button" onClick={() => setMonth(new Date())}>{t.today}</button>
      </div>
      <p className="applications-small">{t.hint}</p>
      <Calendar
        mode="single"
        locale={LOCALES[useLanguage()]}
        month={month}
        onMonthChange={setMonth}
        showOutsideDays={false}
        selected={chosen ?? undefined}
        onDayClick={setChosen}
        modifiers={{ marked: (day) => on(day).length > 0 }}
        modifiersClassNames={{ marked: 'applications-marked' }}
        labels={{ labelPrevious: () => t.previous, labelNext: () => t.next }}
        components={{
          DayContent: ({ date }) => (
            <>
              <span aria-hidden="true">{date.getDate()}</span>
              <span className="sr-only">{t.day(fullDay(date), on(date).length)}</span>
            </>
          ),
        }}
      />
      {chosen && (
        <div className="applications-chosen">
          <h3>{fullDay(chosen)}</h3>
          {listed.length ? (
            <ul>
              {listed.map((each) => (
                <li key={keyOf(each.date)}>
                  <strong>{each.date.title}</strong>
                  <p>{nameOf(each.date.application_id)}</p>
                  <When deadline={each} />
                </li>
              ))}
            </ul>
          ) : <p>{t.none}</p>}
        </div>
      )}
    </section>
  );
}
