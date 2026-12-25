/** The bell in the header and its panel. Contract: "The bell" in docs/decisions/0022-reminders-and-google-calendar.md */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { namesOf } from '@/components/applications/Dates';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useKnownApplications } from '@/hooks/use-applications';
import { useNow } from '@/hooks/use-now';
import { useCopy } from '@/i18n';
import { chooseReminderDays, type Failure } from '@/lib/applications';
import { deadlines, needsAttention, whatIsLeft } from '@/lib/deadlines';
import { allDates, keyOf } from '@/lib/documents';
import { ROUTES } from '@/lib/routes';
import { REMINDER_DAYS, type Entries, type ReminderDays } from '@/services/applications';
import './reminders.css';

const HEADING = 'reminders-heading';

function BellWithPanel({ entries, reminderDays }: { entries: Entries; reminderDays: ReminderDays }) {
  const copy = useCopy();
  const t = copy.applications.reminders;
  const now = useNow();
  const [isOpen, setIsOpen] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** The page takes focus then, not the bell. */
  const isLeaving = useRef(false);

  const nameOf = namesOf(entries.applications, copy);
  const shown = deadlines(allDates(entries, copy), now).filter((each) => needsAttention(each, reminderDays));

  const open = (next: boolean) => {
    setFailure(null);
    setIsOpen(next);
  };
  const choose = async (days: ReminderDays) => {
    setFailure(null);
    setFailure(await chooseReminderDays(days));
  };

  return (
    <Popover open={isOpen} onOpenChange={open}>
      <PopoverTrigger className="reminders-bell" aria-label={t.bell(shown.length)}>
        <Bell aria-hidden="true" className="h-5 w-5" />
        {shown.length > 0 && <span className="reminders-count">{shown.length}</span>}
      </PopoverTrigger>
      <PopoverContent
        ref={panel}
        align="end"
        collisionPadding={8}
        className="reminders-panel"
        aria-labelledby={HEADING}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          panel.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (isLeaving.current) event.preventDefault();
          isLeaving.current = false;
        }}
      >
        <h2 id={HEADING}>{t.title}</h2>
        {shown.length === 0 ? <p>{t.none(reminderDays)}</p> : (
          <ul>
            {shown.map((each) => (
              <li key={keyOf(each.date)} className={each.isOver ? 'overdue' : undefined}>
                <strong>{each.date.title}</strong>
                <p>{nameOf(each.date.application_id)}</p>
                <p className="reminders-left">{whatIsLeft(each, copy)}</p>
              </li>
            ))}
          </ul>
        )}
        <fieldset>
          <legend>{t.remindMe}</legend>
          {REMINDER_DAYS.map((days) => (
            <label key={days}>
              <input type="radio" name="reminder-days" checked={days === reminderDays} onChange={() => void choose(days)} />
              {t.before(days)}
            </label>
          ))}
        </fieldset>
        {failure && <p role="alert" className="reminders-alert">{copy.applications.failures[failure]}</p>}
        <p>
          <Link
            to={ROUTES.applications}
            state={{ focusHeading: true }}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey) return; // a new tab
              isLeaving.current = true;
              open(false);
            }}
          >
            {copy.applications.title}
          </Link>
        </p>
        <p className="reminders-small">{t.onlyHere}</p>
      </PopoverContent>
    </Popover>
  );
}

export function Reminders() {
  const { entries, chosenDays } = useKnownApplications();
  return entries?.can_edit ? <BellWithPanel entries={entries} reminderDays={chosenDays ?? entries.reminder_days} /> : null;
}
