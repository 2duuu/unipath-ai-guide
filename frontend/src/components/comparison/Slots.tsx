/** Three slots to add, change and remove what is compared, with a searchable picker. */
import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Plus, X } from 'lucide-react';
import { useCopy } from '@/i18n';
import { MAX_COMPARED, useSelection, type Choice, type Selection } from '@/lib/comparison/selection';

const slotId = (selection: Selection, index: number) => `${selection.kind}-slot-${index}`;

/** For searching without regard to case and diacritics. */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Slots({ selection, choices }: {
  selection: Selection;
  /** null while they load. */
  choices: Choice[] | null;
}) {
  const copy = useCopy();
  const c = copy.comparison;
  const { selected } = useSelection(selection);
  /** The slot being filled. */
  const [slot, setSlot] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const removed = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const focusSlot = (index: number) => document.getElementById(slotId(selection, index))?.focus();
  const open = (index: number) => {
    setSlot(index);
    setSearch('');
    setIsOpen(true);
  };
  const choose = (choice: Choice) => {
    const current = selected[slot];
    if (current) selection.swap(current.id, choice);
    else selection.add(choice);
    setIsOpen(false);
  };
  const remove = (id: number) => {
    removed.current = true;
    selection.remove(id);
  };

  const available = (choices ?? []).filter(({ id }) => !selected.some((choice) => choice.id === id));
  const found = available.filter(({ label }) => plain(label).includes(plain(search.trim())));

  return (
    <>
      <ul className="comparison-slots" aria-label={c.slots.label}>
        {Array.from({ length: MAX_COMPARED }, (_, index) => {
          const choice = selected[index];
          return choice ? (
            <li key={choice.id} className="comparison-slot filled">
              <span className="comparison-slot-name">
                <strong>{choice.name}</strong>{choice.label.slice(choice.name.length)}
              </span>
              <span className="comparison-slot-actions">
                <button
                  type="button"
                  id={slotId(selection, index)}
                  className="compare-button"
                  aria-label={c.named(c.slots.change, choice.label)}
                  onClick={() => open(index)}
                >
                  {c.slots.change}
                </button>
                <button
                  type="button"
                  className="compare-button"
                  aria-label={c.named(c.remove, choice.label)}
                  onClick={() => remove(choice.id)}
                >
                  <X aria-hidden="true" className="w-5 h-5" />
                </button>
              </span>
            </li>
          ) : (
            <li key={`empty-${index}`} className="comparison-slot">
              <button
                type="button"
                id={slotId(selection, index)}
                className="comparison-slot-add"
                // The removed item's button is gone, so focus moves to the first empty slot.
                ref={(button) => {
                  if (button && removed.current && index === selected.length) {
                    removed.current = false;
                    button.focus();
                  }
                }}
                onClick={() => open(selected.length)}
              >
                <Plus aria-hidden="true" className="w-5 h-5" />
                {c.slots.add[selection.kind]}
              </button>
            </li>
          );
        })}
      </ul>

      <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="comparison-overlay" />
          <Dialog.Content
            className="comparison-picker"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              searchRef.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              focusSlot(slot);
            }}
          >
            <div className="comparison-picker-header">
              <Dialog.Title>{c.slots.choose[selection.kind]}</Dialog.Title>
              <Dialog.Close className="compare-button" aria-label={c.slots.close}>
                <X aria-hidden="true" className="w-5 h-5" />
              </Dialog.Close>
            </div>
            <label>
              {c.slots.search}
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <ul>
              {found.map((choice) => (
                <li key={choice.id}>
                  <button type="button" onClick={() => choose(choice)}>{choice.label}</button>
                </li>
              ))}
            </ul>
            <p role="status">
              {!choices ? copy.universities.loading : found.length ? '' : c.slots.nothingFound}
            </p>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
