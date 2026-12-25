/**
 * The profile in the header, with the reminders in its panel. Contracts: docs/decisions/0025-navbar-order-and-profile-panel.md
 * and "The bell" in docs/decisions/0022-reminders-and-google-calendar.md
 */
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { User } from 'lucide-react';
import { namesOf } from '@/components/applications/Dates';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/contexts/AuthContext';
import { useKnownApplications } from '@/hooks/use-applications';
import { useNow } from '@/hooks/use-now';
import { useCopy } from '@/i18n';
import { chooseReminderDays, type Failure } from '@/lib/applications';
import { deadlines, needsAttention, whatIsLeft } from '@/lib/deadlines';
import { allDates, keyOf } from '@/lib/documents';
import { ROUTES } from '@/lib/routes';
import { REMINDER_DAYS, type Entries, type ReminderDays } from '@/services/applications';
import { cn } from '@/lib/utils';
import './reminders.css';

const HEADING = 'reminders-heading';

interface ProfileProps {
  username: string;
  /** Null without reminders: no such package, not loaded yet, or loading failed. */
  entries: Entries | null;
  reminderDays: ReminderDays;
  /** The student follows a link in the panel, in this tab. */
  onFollow: () => void;
}

function ProfileWithPanel({ username, entries, reminderDays, onFollow }: ProfileProps) {
  const copy = useCopy();
  const t = copy.applications.reminders;
  const now = useNow();
  const [isOpen, setIsOpen] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** The page takes focus then, not the button. */
  const isLeaving = useRef(false);

  const nameOf = namesOf(entries?.applications ?? [], copy);
  const shown = deadlines(entries ? allDates(entries, copy) : [], now).filter((each) => needsAttention(each, reminderDays));
  const name = copy.nav.profileOf(username);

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
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={entries ? `${name}. ${t.bell(shown.length)}` : name}
          className={cn('profile-button relative h-10 w-10 px-0 xl:h-9 xl:w-auto xl:px-4 [&_svg]:size-5 xl:[&_svg]:size-4', shown.length > 0 && 'xl:gap-5')}
        >
          <User aria-hidden="true" />
          {shown.length > 0 && <span className="reminders-count">{shown.length}</span>}
          <span className="hidden max-w-32 truncate xl:block">{username}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={panel}
        align="end"
        collisionPadding={8}
        className="reminders-panel"
        {...(entries ? { 'aria-labelledby': HEADING } : { 'aria-label': copy.nav.myProfile })}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          panel.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (isLeaving.current) event.preventDefault();
          isLeaving.current = false;
        }}
      >
        {entries && (
          <>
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
          </>
        )}
        <p>
          <Link
            to={ROUTES.applications}
            state={{ focusHeading: true }}
            onClick={(event) => {
              if (event.ctrlKey || event.metaKey || event.shiftKey) return; // a new tab
              isLeaving.current = true;
              open(false);
              onFollow();
            }}
          >
            {copy.applications.title}
          </Link>
        </p>
        {entries && <p className="reminders-small">{t.onlyHere}</p>}
        <Button asChild className="w-full">
          <Link to={ROUTES.account} onClick={() => { open(false); onFollow(); }}>
            <User aria-hidden="true" />
            {copy.nav.myProfile}
          </Link>
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function Profile({ onFollow }: Pick<ProfileProps, 'onFollow'>) {
  const { user } = useAuth();
  const { entries, chosenDays } = useKnownApplications();
  if (!user) return null;
  const known = entries?.can_edit ? entries : null;
  return (
    <ProfileWithPanel
      key={user.id}
      username={user.username}
      entries={known}
      reminderDays={chosenDays ?? known?.reminder_days ?? 7}
      onFollow={onFollow}
    />
  );
}
