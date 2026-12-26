/** Help with the words of one entry. Contract: docs/decisions/0030-phrasing-help-in-the-cv.md, and 0031 */
import { useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { CircleHelp, MessageCircleMore, PencilLine } from 'lucide-react';
import { Rephrase } from '@/components/training/CvRephrase';
import { dictionaries, useCopy, useLanguage, type Language } from '@/i18n';
import { ideasOf, languageOf, topicOf, type Idea, type Rule, type Topic } from '@/lib/cvPhrasing';
import type { CvSection, Entry } from '@/services/training';

const TABS = ['question', 'ways', 'example'] as const;
const IDEAS_AFTER = 500;
const WITH_WORDS: readonly Rule[] = ['duty', 'part', 'passive'];
const WITH_WAYS: readonly Rule[] = ['wish'];
type HelpedSection = Exclude<CvSection, 'languages'>;

/** One question at a time. Give it the topic as its key. */
function Question({ section, topic }: { section: HelpedSection; topic: Topic | null }) {
  const { cv: t } = useCopy().training;
  const [index, setIndex] = useState(0);
  // Read out only for the button, not when the typing changes the topic.
  const [isLive, setIsLive] = useState(false);
  const questions = [...(topic ? t.phrasing.questions[topic] : []), ...t.questions[section]];
  return (
    <>
      <p className="applications-small">{t.question}</p>
      <p className="training-question-text" aria-live={isLive ? 'polite' : 'off'}><span key={index}>{questions[index]}</span></p>
      <button
        type="button"
        className="applications-quiet"
        onFocus={() => setIsLive(true)}
        onBlur={() => setIsLive(false)}
        onClick={() => setIndex((index + 1) % questions.length)}
      >
        {t.nextQuestion}
      </button>
      <p className="applications-small">{t.notEvery}</p>
    </>
  );
}

function Words({ words, lang }: { words: string[]; lang?: Language }) {
  const { ideas: t } = useCopy().training.cv.phrasing;
  return (
    <div className="training-words">
      <p className="applications-small">{t.words}</p>
      <ul lang={lang}>{words.map((word) => <li key={word}>{word}</li>)}</ul>
    </div>
  );
}

/** A way to say it, with its gaps marked. */
const withGaps = (way: string) => way.split(/(\[[^\]]+\])/).map((part, index) => (index % 2 ? <mark key={index}>{part}</mark> : part));

/** What changed last, once the typing stops for a moment. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), IDEAS_AFTER);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function Ideas({ section, entry, verbs, ways, lang, onShow }: {
  section: HelpedSection;
  entry: Entry;
  verbs: string[];
  ways: string[];
  lang?: Language;
  onShow: (idea: Idea) => void;
}) {
  const { ideas: t, tabs } = useCopy().training.cv.phrasing;
  const settled = useSettled(entry);
  const [current, setCurrent] = useState<{ rule: Rule | null; index: number }>({ rule: null, index: 0 });
  const ideas = ideasOf(section, settled);
  // The same idea stays open while it is there. Then the one that took its place.
  const same = ideas.findIndex(({ rule }) => rule === current.rule);
  const index = same >= 0 ? same : current.index < ideas.length ? current.index : 0;
  const idea = ideas[index] as Idea | undefined;
  const open = (at: number) => setCurrent({ rule: ideas[at]?.rule ?? null, index: at });
  if (current.rule !== (idea?.rule ?? null) || current.index !== index) open(index);
  if (!idea && !settled.details.trim()) return null;

  const show = () => {
    if (!idea) return;
    // The text may have changed since the ideas were made.
    onShow(ideasOf(section, entry).find(({ rule }) => rule === idea.rule) ?? { ...idea, start: 0, end: 0 });
  };
  return (
    <section className="training-ideas" aria-labelledby="cv-ideas">
      <h4 id="cv-ideas"><PencilLine aria-hidden="true" />{t.title}</h4>
      {!idea ? <p>{t.none}</p> : (
        <>
          <p className="applications-small">{t.count(index + 1, ideas.length)}</p>
          <div className="training-idea" key={idea.rule}>
            {idea.quote && <p className="training-quote"><q lang={lang}>{idea.quote}</q></p>}
            <p>{t.advice[idea.rule]}</p>
            {WITH_WORDS.includes(idea.rule) && <Words words={verbs} lang={lang} />}
            {WITH_WAYS.includes(idea.rule) && (
              <>
                <p className="applications-small">{tabs.ways}</p>
                <ul className="training-ways" lang={lang}>{ways.slice(-2).map((way) => <li key={way}>{withGaps(way)}</li>)}</ul>
              </>
            )}
          </div>
          <div className="training-buttons">
            <button type="button" className="applications-quiet" onClick={show}>{t.show}</button>
            {ideas.length > 1 && <button type="button" className="applications-quiet" onClick={() => open((index + 1) % ideas.length)}>{t.next}</button>}
          </div>
        </>
      )}
    </section>
  );
}

/** Give it the entry as its key. */
export function Phrasing({ section, entry, titles, onShow, onRephrase }: {
  section: HelpedSection;
  entry: Entry;
  /** The language of the titles in the PDF. */
  titles: Language;
  onShow: (place: Pick<Idea, 'field' | 'start' | 'end'>) => void;
  /** The student chose these words for the details. */
  onRephrase: (details: string) => void;
}) {
  const { exampleTitle, phrasing: t } = useCopy().training.cv;
  const page = useLanguage();
  const language = languageOf(section, entry, titles);
  const topic = topicOf(section, entry);
  const help = dictionaries[language].training.cv.phrasing.help[topic ?? section];
  const lang = language === page ? undefined : language;
  return (
    <>
      <div className="training-question">
        <CircleHelp aria-hidden="true" />
        <Tabs.Root defaultValue={TABS[0]}>
          {topic && <p className="training-topic">{t.topic(t.topics[topic])}</p>}
          <Tabs.List className="training-tabs" aria-label={t.label}>
            {TABS.map((tab) => <Tabs.Trigger key={tab} value={tab}>{t.tabs[tab]}</Tabs.Trigger>)}
          </Tabs.List>
          <Tabs.Content value="question"><Question key={topic} section={section} topic={topic} /></Tabs.Content>
          <Tabs.Content value="ways">
            <ul className="training-ways" lang={lang}>{help.ways.map((way) => <li key={way}>{withGaps(way)}</li>)}</ul>
            <Words words={help.verbs} lang={lang} />
            <p className="applications-small">{t.waysHint}</p>
          </Tabs.Content>
          <Tabs.Content value="example">
            <p className="applications-small">{exampleTitle}</p>
            <dl className="training-change">
              <div><dt>{t.before}</dt><dd lang={lang}>{help.before}</dd></div>
              <div className="after"><dt>{t.after}</dt><dd lang={lang}>{help.after}</dd></div>
            </dl>
            <p className="training-why"><MessageCircleMore aria-hidden="true" />{t.why[topic ?? section]}</p>
          </Tabs.Content>
        </Tabs.Root>
      </div>
      <Ideas section={section} entry={entry} verbs={help.verbs} ways={help.ways} lang={lang} onShow={onShow} />
      <Rephrase
        section={section}
        title={entry.title ?? entry.name}
        text={entry.details}
        language={language}
        lang={lang}
        onUse={onRephrase}
        onReturn={() => onShow({ field: 'details', start: entry.details.length, end: entry.details.length })}
      />
    </>
  );
}
