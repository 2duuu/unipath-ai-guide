/** The documents of each application, one card at a time. Contract: "Page /documents" in docs/decisions/0024-document-checklist.md */
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Circle, CircleCheck, Contrast, Send } from 'lucide-react';
import { LockedBox, SignInLink } from '@/components/applications/Account';
import { AddDocumentsForm, EditDocumentForm } from '@/components/applications/DocumentForms';
import { Folder } from '@/components/applications/Folder';
import { useNow } from '@/hooks/use-now';
import { useCopy } from '@/i18n';
import { chooseStatus, deleteDocument, type Failure } from '@/lib/applications';
import { dayOf, deadlines, whatIsLeft, type Deadline } from '@/lib/deadlines';
import { documentName, documentsOf, dueDates, isReady } from '@/lib/documents';
import { ROUTES } from '@/lib/routes';
import { DOCUMENT_STATUSES, type Application, type ApplicationDocument, type DocumentStatus, type Entries } from '@/services/applications';
import './documents.css';

/** The page's heading, which gets focus when the element that had it is gone. */
export const DOCUMENTS_HEADING = 'documents-heading';
const ADD = 'add-documents';
const editId = (id: number) => `edit-document-${id}`;
const SYMBOLS = { todo: Circle, in_progress: Contrast, ready: CircleCheck, sent: Send };

type OpenForm = { application: number; document: ApplicationDocument | null };
/** Shown at the document that it is about, or below the list. */
interface Message { text: string; failure?: Failure; document?: number }

interface ItemActions {
  /** Null when the package does not include changes. */
  edit: (() => void) | null;
  isEditing: boolean;
  setStatus: (status: DocumentStatus) => void;
  remove: () => void;
}

function Alert({ message }: { message: Message }) {
  const { nav } = useCopy();
  return (
    <p role="alert" className="applications-alert">
      {message.text} {message.failure === 'signIn' && <SignInLink from="documents">{nav.logIn}</SignInLink>}
    </p>
  );
}

function Item({ document, due, message, actions }: {
  document: ApplicationDocument;
  due: Deadline | undefined;
  message: Message | null;
  actions: ItemActions;
}) {
  const copy = useCopy();
  const { applications: a, documents: t } = copy;
  const name = documentName(document, copy);
  const { status } = document;
  const Symbol = SYMBOLS[status];
  return (
    <li className={`documents-item ${status}${due?.isOver && !isReady(document) ? ' overdue' : ''}`}>
      <div className="documents-item-text">
        <h3>{name}</h3>
        {due && document.due_date && (
          <p>
            <span className="documents-due">{t.dueOn(copy.format.date(dayOf(document.due_date)))}</span>
            {!isReady(document) && <> <strong className="documents-left">{whatIsLeft(due, copy)}</strong></>}
          </p>
        )}
        {document.note && <p className="applications-note">{document.note}</p>}
        {document.kind === 'cv' && <p><Link to={ROUTES.cv} state={{ focusHeading: true }}>{copy.training.cv.open}</Link></p>}
        {document.kind === 'motivation_letter' && (
          <p><Link to={ROUTES.letter} state={{ application: document.application_id, focusHeading: true }}>{copy.training.letter.open}</Link></p>
        )}
        {document.kind === 'recommendation_letter' && (
          <p>
            <Link to={ROUTES.recommendation} state={{ application: document.application_id, focusHeading: true }}>{copy.training.recommendation.open}</Link>
          </p>
        )}
        <p className="applications-small">{a.addedByYou}</p>
      </div>
      <div className="documents-item-side">
        <div className="documents-status">
          <Symbol aria-hidden="true" />
          {actions.edit ? (
            <select aria-label={a.named(t.status, name)} value={status} onChange={(event) => actions.setStatus(event.target.value as DocumentStatus)}>
              {DOCUMENT_STATUSES.map((each) => <option key={each} value={each}>{t.statuses[each]}</option>)}
            </select>
          ) : <span>{t.statuses[status]}</span>}
        </div>
        <div className="applications-date-buttons">
          {actions.edit && (
            <button
              type="button"
              id={editId(document.id)}
              className="applications-quiet"
              aria-label={a.named(a.edit, name)}
              disabled={actions.isEditing}
              onClick={actions.edit}
            >
              {a.edit}
            </button>
          )}
          <button type="button" className="applications-quiet" aria-label={a.named(a.delete, name)} onClick={actions.remove}>{a.delete}</button>
        </div>
      </div>
      {message && <Alert message={message} />}
    </li>
  );
}

/** `asked` is the application whose link was followed. */
export function Checklist({ entries: { can_edit: canEdit, applications, documents }, asked }: { entries: Entries; asked: number | null }) {
  const copy = useCopy();
  const { applications: a, documents: t } = copy;
  const now = useNow();
  /** Null when the student has closed all. */
  const [chosen, setChosen] = useState<number | null | undefined>(asked ?? undefined);
  const [openForm, setForm] = useState<OpenForm | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  /** The element that gets focus once it is on the page, because the one that had it goes away. */
  const nextFocus = useRef<string | null>(null);
  const isDeleting = useRef(false);

  useEffect(() => {
    if (!nextFocus.current) return;
    const element = document.getElementById(nextFocus.current) ?? document.getElementById(DOCUMENTS_HEADING);
    nextFocus.current = null;
    element?.focus();
  });

  // Another tab may have deleted the application.
  const isThere = (id: number) => applications.some((application) => application.id === id);
  const form = openForm && canEdit && isThere(openForm.application) ? openForm : null;
  /** Why an open form had to go: another tab has deleted its application, or the package has ended. */
  const lost: Failure | null = openForm && !form ? (canEdit ? 'gone' : 'notIncluded') : null;
  const lostText = lost && a.failures[lost];
  useEffect(() => {
    if (!lost || !lostText) return;
    nextFocus.current = DOCUMENTS_HEADING;
    setForm(null);
    setMessage({ text: lostText, failure: lost });
  }, [lost, lostText]);
  const openId = chosen === null ? null : chosen !== undefined && isThere(chosen) ? chosen : applications[0]?.id;

  const open = (next: OpenForm) => {
    setMessage(null);
    setForm(next);
  };
  const close = (focus: string, text?: string) => {
    nextFocus.current = focus;
    setForm(null);
    // A status that could not be saved while the form was open is still worth knowing.
    setMessage((current) => (text ? { text } : current?.failure ? current : null));
  };
  const textOf = (failure: Failure) => (failure === 'limit' ? t.limit : a.failures[failure]);
  const setStatus = async (id: number, status: DocumentStatus) => {
    setMessage(null);
    const failure = await chooseStatus(id, status);
    if (failure) setMessage({ text: textOf(failure), failure, document: id });
  };
  const remove = async (id: number, name: string) => {
    if (isDeleting.current || !window.confirm(a.confirmDate(name))) return;
    isDeleting.current = true;
    setMessage(null);
    const failure = await deleteDocument(id);
    isDeleting.current = false;
    if (!failure) nextFocus.current = DOCUMENTS_HEADING;
    setMessage(failure ? { text: textOf(failure), failure, document: id } : { text: a.deleted });
  };

  const panel = (application: Application) => {
    const own = documentsOf(documents, application.id);
    const ready = own.filter(isReady).length;
    const due = deadlines(dueDates(own, copy), now);
    const next = due.find(({ date }) => !date.done);
    const nextDocument = next && own.find(({ id }) => id === next.date.id);
    const edited = form?.document;
    // Deleted in another tab, the document keeps its place while its form is open, so that what was typed stays.
    const rows = edited && !own.some(({ id }) => id === edited.id) ? [...own, edited].sort((one, other) => one.id - other.id) : own;
    const editForm = edited && (
      <EditDocumentForm document={edited} onSaved={() => close(editId(edited.id), a.saved)} onCancel={() => close(editId(edited.id))} />
    );
    return (
      <div className="documents-panel" id={`documents-of-${application.id}`}>
        <div className="documents-overview">
          <Folder ready={ready} total={own.length} />
          <div>
            <p className="documents-progress">{own.length ? t.progress(ready, own.length) : t.none}</p>
            {next && nextDocument && <p>{t.next(documentName(nextDocument, copy), whatIsLeft(next, copy))}</p>}
            {!own.length && canEdit && <p>{t.empty}</p>}
          </div>
        </div>
        {rows.length > 0 && (
          <ul className="documents-list">
            {rows.map((document) => (
              <Fragment key={document.id}>
                {document.id === edited?.id ? <li>{editForm}</li> : (
                  <Item
                    document={document}
                    due={due.find(({ date }) => date.id === document.id)}
                    message={message?.failure && message.document === document.id ? message : null}
                    actions={{
                      edit: canEdit ? () => open({ application: application.id, document }) : null,
                      isEditing: form !== null,
                      setStatus: (status) => void setStatus(document.id, status),
                      remove: () => void remove(document.id, documentName(document, copy)),
                    }}
                  />
                )}
              </Fragment>
            ))}
          </ul>
        )}
        {form && !edited && (
          <AddDocumentsForm applicationId={application.id} documents={own} onSaved={() => close(ADD, a.saved)} onCancel={() => close(ADD)} />
        )}
        {canEdit && !(form && !edited) && (
          <button
            type="button"
            id={ADD}
            className="applications-button primary"
            disabled={form !== null}
            onClick={() => open({ application: application.id, document: null })}
          >
            {t.add}
          </button>
        )}
      </div>
    );
  };
  // Not while a form stands in its place.
  const isAtDocument = message?.document !== undefined && message.document !== form?.document?.id && documents.some(({ id, application_id }) => id === message.document && application_id === openId);

  return (
    <>
      {!canEdit && (
        <LockedBox>{t.notIncluded}{documents.length > 0 && ` ${a.keepsEntries}`}</LockedBox>
      )}
      {canEdit && !applications.length && (
        <div className="applications-box">
          <p>{t.noApplications}</p>
          <p><Link to={ROUTES.applications}>{a.title}</Link></p>
        </div>
      )}
      <p role="status" className="applications-status">{message && !message.failure ? message.text : ''}</p>
      {message?.failure && !isAtDocument && <Alert message={message} />}
      {applications.map((application) => {
        const isOpen = application.id === openId;
        const own = documentsOf(documents, application.id);
        return (
          <section key={application.id} className={`documents-card${isOpen ? ' open' : ''}`} aria-labelledby={`documents-title-${application.id}`}>
            <h2 id={`documents-title-${application.id}`}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `documents-of-${application.id}` : undefined}
                disabled={form !== null}
                onClick={() => {
                  setMessage(null);
                  setChosen(isOpen ? null : application.id);
                }}
              >
                <span className="documents-title">
                  <span>{application.program_name}</span>{' '}
                  <span className="documents-university">{application.university_name}</span>
                </span>{' '}
                <span className="documents-count">{own.length ? t.progress(own.filter(isReady).length, own.length) : t.none}</span>
                <ChevronDown aria-hidden="true" />
              </button>
            </h2>
            {isOpen && panel(application)}
          </section>
        );
      })}
    </>
  );
}
