/** The forms that add documents to a checklist and change one. Contract: docs/decisions/0024-document-checklist.md */
import { useRef, useState } from 'react';
import { Field, Form, NAME_LENGTH, NOTE_LENGTH, clean, isDate, type Closing } from '@/components/applications/Forms';
import { useCopy } from '@/i18n';
import { addDocuments, changeDocument } from '@/lib/applications';
import { documentName } from '@/lib/documents';
import { DOCUMENT_KINDS, DOCUMENT_STATUSES, type ApplicationDocument, type DocumentKind, type DocumentStatus } from '@/services/applications';

/** An optional date, and whether what is typed is wrong. A date of which only a part was typed has no value. */
function useOptionalDate(initial: string | null) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial ?? '');
  const isWrong = () => Boolean(ref.current?.validity.badInput) || (value !== '' && !isDate(value));
  return { value, isWrong, input: { ref, type: 'date', value, onChange: (event: { target: HTMLInputElement }) => setValue(event.target.value) } };
}

export function AddDocumentsForm({ applicationId, documents, ...closing }: Closing & { applicationId: number; documents: ApplicationDocument[] }) {
  const copy = useCopy();
  const t = copy.documents;
  const [ticked, setTicked] = useState<DocumentKind[]>([]);
  const [another, setAnother] = useState('');
  const due = useOptionalDate(null);
  const [wrong, setWrong] = useState({ another: false, due: false });
  const kinds = DOCUMENT_KINDS.filter((kind) => !documents.some((document) => document.kind === kind));
  // Another tab may have added one of them.
  const chosen = kinds.filter((kind) => ticked.includes(kind));

  const check = () => {
    const found = { another: !chosen.length && !clean(another), due: due.isWrong() };
    setWrong(found);
    return !found.another && !found.due;
  };
  const send = () => addDocuments({
    application_id: applicationId,
    documents: [...chosen.map((kind) => ({ kind })), ...(clean(another) ? [{ name: clean(another) }] : [])],
    due_date: due.value || null,
  });
  return (
    <Form title={t.add} level="h3" failures={{ limit: t.limit }} check={check} send={send} {...closing}>
      {kinds.length > 0 && (
        <fieldset className="documents-general">
          <legend>{t.choose}</legend>
          <p className="applications-small">{t.general}</p>
          <div>
            {kinds.map((kind) => (
              <label key={kind}>
                <input
                  type="checkbox"
                  checked={ticked.includes(kind)}
                  onChange={({ target }) => setTicked(target.checked ? [...ticked, kind] : ticked.filter((each) => each !== kind))}
                />
                {t.kinds[kind]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field label={t.another} error={wrong.another ? t.chooseError : undefined}>
        {(props) => (
          <input {...props} type="text" autoComplete="off" maxLength={NAME_LENGTH} value={another} onChange={(event) => setAnother(event.target.value)} />
        )}
      </Field>
      <Field label={t.dueForAll} error={wrong.due ? copy.applications.form.errors.date : undefined}>
        {(props) => <input {...props} {...due.input} />}
      </Field>
    </Form>
  );
}

export function EditDocumentForm({ document, ...closing }: Closing & { document: ApplicationDocument }) {
  const copy = useCopy();
  const t = copy.documents;
  /** Null until it is changed, so that a general document stays one. */
  const [typed, setTyped] = useState<string | null>(null);
  const [status, setStatus] = useState<DocumentStatus>(document.status);
  const [note, setNote] = useState(document.note ?? '');
  const due = useOptionalDate(document.due_date);
  const [wrong, setWrong] = useState({ name: false, due: false });
  const name = typed ?? documentName(document, copy);

  const check = () => {
    const found = { name: !clean(name), due: due.isWrong() };
    setWrong(found);
    return !found.name && !found.due;
  };
  const send = () => changeDocument(document.id, {
    ...(document.kind && clean(name) === documentName(document, copy) ? { kind: document.kind } : { name: clean(name) }),
    status,
    due_date: due.value || null,
    note: clean(note) || null,
  });
  return (
    <Form title={t.change} level="h3" failures={{ limit: t.limit }} check={check} send={send} {...closing}>
      <Field label={t.name} error={wrong.name ? t.nameError : undefined}>
        {(props) => (
          <input {...props} type="text" autoComplete="off" maxLength={NAME_LENGTH} value={name} onChange={(event) => setTyped(event.target.value)} />
        )}
      </Field>
      <div className="applications-when">
        <Field label={t.status}>
          {(props) => (
            <select {...props} value={status} onChange={(event) => setStatus(event.target.value as DocumentStatus)}>
              {DOCUMENT_STATUSES.map((each) => <option key={each} value={each}>{t.statuses[each]}</option>)}
            </select>
          )}
        </Field>
        <Field label={t.due} error={wrong.due ? copy.applications.form.errors.date : undefined}>
          {(props) => <input {...props} {...due.input} />}
        </Field>
      </div>
      <Field label={copy.applications.form.note}>
        {(props) => <textarea {...props} rows={3} maxLength={NOTE_LENGTH} value={note} onChange={(event) => setNote(event.target.value)} />}
      </Field>
    </Form>
  );
}
