/** Compare programs from the quiz results, or any universities. Contract: docs/contracts.md */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { ComparedProgram } from '@/components/comparison/ComparedProgram';
import { ComparedUniversity } from '@/components/comparison/ComparedUniversity';
import { ComparisonExports } from '@/components/comparison/ComparisonExports';
import { SelectionStatus } from '@/components/comparison/controls';
import { CountedList, UncountedPair } from '@/components/comparison/Counted';
import { Slots } from '@/components/comparison/Slots';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCopy } from '@/i18n';
import { MAX_COMPARED, programSelection, universitySelection, useSelection } from '@/lib/comparison/selection';
import { isCounted, loadCounted, useCounted } from '@/lib/comparison/counted';
import { comparisonView } from '@/lib/comparison/view';
import { useAuth } from '@/contexts/AuthContext';
import { deleteComparison, loadComparison, useComparison } from '@/lib/keptComparison';
import { clearQuizResults, programChoice, setSignInReason, useKeptResults } from '@/lib/keptResults';
import { ROUTES } from '@/lib/routes';
import { getUniversities, type University } from '@/services/universities';

function Programs({ onDeleted }: { onDeleted: () => void }) {
  const copy = useCopy();
  const c = copy.comparison;
  const quizResults = useKeptResults();
  const { kept, loading, deleting, failed } = useComparison();
  const { user, loading: signingIn } = useAuth();
  const { selected, max } = useSelection(programSelection);
  const { counted } = useCounted();
  const data = kept?.comparison;
  const isLimited = max < MAX_COMPARED;
  const account = user?.id;
  const comparedRef = useRef<HTMLDivElement>(null);
  /** What the student opened with a button, which is gone then, or is far from the programs. */
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    if (isLimited && account !== undefined) void loadCounted();
  }, [isLimited, account]);
  useEffect(() => {
    if (opened) comparedRef.current?.focus();
  }, [opened]);

  // Until the sign-in is checked, the results in the tab could be another student's.
  if (signingIn || loading) return <p role="status" className="comparison-empty">{c.kept.loading}</p>;
  if (failed === 'load') {
    return (
      <div role="alert" className="comparison-limit">
        <p>{c.kept.loadFailed}</p>
        <button type="button" className="compare-button" onClick={() => void loadComparison()}>{copy.common.tryAgain}</button>
      </div>
    );
  }
  if (!data?.programs.length) {
    return (
      <div className="comparison-empty">
        <p>{c.page.noResults}</p>
        <p><Link to={ROUTES.quiz}>{c.page.toQuiz}</Link></p>
      </div>
    );
  }

  const programs = selected
    .map(({ id }) => data.programs.find((program) => program.program_id === id))
    .filter(Boolean);
  const view = comparisonView(copy, data);
  const choices = data.programs.map(programChoice);
  const pair = programs.map((program) => program.program_id);
  const isOpen = !isLimited || pair.length < 2 || (user && counted && isCounted(counted, pair));
  const open = () => setOpened((times) => times + 1);
  const compared = programs.length === 0 ? (
    <p className="comparison-empty">{c.empty}</p>
  ) : !isOpen ? (
    <UncountedPair pair={pair} choices={choices} onCounted={open} />
  ) : (
    <div ref={comparedRef} className="compared-programs" role="group" aria-label={c.listLabel.programs} tabIndex={0}>
      {programs.map((program) => <ComparedProgram key={program.program_id} program={program} view={view} />)}
    </div>
  );
  const remove = async () => {
    if (deleting || !window.confirm(c.kept.confirmDelete)) return;
    if (!(await deleteComparison())) return;
    clearQuizResults();
    onDeleted();
  };

  return (
    <>
      {quizResults && <p className="comparison-back"><Link to={ROUTES.quiz}>{c.page.toResults}</Link></p>}
      <p>{c.intro.programs(max)} {view.scoreMeaning} <strong>{c.notAdmission}</strong></p>
      <div className="comparison-kept">
        <p className="comparison-small">
          {kept.savedAt ? c.kept.saved(copy.format.date(kept.savedAt)) : failed === 'save' ? c.kept.notSaved : user && failed !== 'signIn' && failed !== 'deleteSignIn' ? '' : c.kept.inTab}
        </p>
        <button type="button" className="comparison-quiet" aria-disabled={deleting} onClick={() => void remove()}>{c.kept.delete}</button>
      </div>
      {failed === 'delete' && <p role="alert" className="comparison-limit">{c.kept.deleteFailed}</p>}
      {failed === 'deleteSignIn' && (
        <p role="alert" className="comparison-limit">
          {c.kept.deleteSignIn}{' '}
          <Link to={ROUTES.login} onClick={() => setSignInReason('downloads')}>{c.exports.signIn}</Link>
        </p>
      )}
      {view.pageNotice && <p className="comparison-invented">{view.pageNotice}</p>}
      <SelectionStatus selection={programSelection} />
      <Slots selection={programSelection} choices={choices} />
      {compared}
      {programs.length > 0 && isOpen && <p className="comparison-small">{view.pageNotes.join(' ')}</p>}
      {user && isLimited && (
        <CountedList
          choices={choices}
          onOpen={(pairToOpen) => {
            programSelection.choose(pairToOpen);
            open();
          }}
        />
      )}
      <ComparisonExports
        key={kept.snapshot}
        data={data}
        excelHint={view.excelHint}
        selected={selected.map(({ id }) => id)}
        limit={max < MAX_COMPARED ? max : null}
        snapshot={kept.snapshot}
        onSignIn={() => setSignInReason('downloads')}
      />
    </>
  );
}

function Universities() {
  const copy = useCopy();
  const c = copy.comparison;
  const { kept } = useComparison();
  const { loading: signingIn } = useAuth();
  const { selected, max } = useSelection(universitySelection);
  const [universities, setUniversities] = useState<University[] | null>(null);
  const [failed, setFailed] = useState(false);

  const panelRef = useRef<HTMLDivElement>(null);
  const load = () => {
    setFailed(false);
    getUniversities().then(setUniversities).catch(() => setFailed(true));
  };
  useEffect(load, []);
  const retry = () => {
    // The button goes away, so focus moves to the part of the page that it was in.
    panelRef.current?.focus();
    load();
  };

  const choices = universities && universities
    .map(({ id, name }) => ({ id, name, label: name }))
    .sort((a, b) => a.name.localeCompare(b.name, copy.meta.locale));
  const compared = selected.map(({ id }) => universities?.find((university) => university.id === id)).filter(Boolean);

  return (
    <div ref={panelRef} tabIndex={-1}>
      {failed ? (
        <div role="alert" className="comparison-limit">
          <p>{copy.universities.loadError}</p>
          <button type="button" className="compare-button" onClick={retry}>{copy.common.tryAgain}</button>
        </div>
      ) : (
        <>
          <p>{c.intro.universities(max)}</p>
          <SelectionStatus selection={universitySelection} />
          <Slots selection={universitySelection} choices={choices} />
          {!universities && <p>{copy.universities.loading}</p>}
          {compared.length > 0 && (
            <>
              <div className="compared-programs" role="group" aria-label={c.listLabel.universities} tabIndex={0}>
                {compared.map((university) => (
                  <ComparedUniversity key={university.id} university={university} results={signingIn ? 'loading' : kept?.comparison ?? null} />
                ))}
              </div>
              <p className="comparison-small">{c.factsNote} {c.about.unknown}</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

export default function Compare() {
  const c = useCopy().comparison;
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const tab = params.get('tab') === 'universities' ? 'universities' : 'programs';

  useEffect(() => {
    programSelection.quiet();
    universitySelection.quiet();
    setSignInReason(null); // an earlier sign-in was not completed
  }, []);
  useEffect(() => {
    if (state?.focusHeading) headingRef.current?.focus();
  }, [state]);

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="comparison-page">
        <div className="comparison">
          <h1 ref={headingRef} tabIndex={-1}>{c.page.title}</h1>
          <Tabs
            value={tab}
            onValueChange={(next) => setParams(next === 'universities' ? { tab: next } : {}, { replace: true })}
          >
            <TabsList className="comparison-tabs">
              <TabsTrigger value="programs">{c.page.tabs.programs}</TabsTrigger>
              <TabsTrigger value="universities">{c.page.tabs.universities}</TabsTrigger>
            </TabsList>
            <TabsContent value="programs"><Programs onDeleted={() => headingRef.current?.focus()} /></TabsContent>
            <TabsContent value="universities"><Universities /></TabsContent>
          </Tabs>
        </div>
      </main>
      <Footer />
    </div>
  );
}
