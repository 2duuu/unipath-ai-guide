/** Compare programs from the quiz results, or any universities. Contract: docs/contracts.md */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { ComparedProgram } from '@/components/comparison/ComparedProgram';
import { ComparedUniversity } from '@/components/comparison/ComparedUniversity';
import { ComparisonExports } from '@/components/comparison/ComparisonExports';
import { SelectionStatus } from '@/components/comparison/controls';
import { Slots } from '@/components/comparison/Slots';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useCopy } from '@/i18n';
import { MAX_COMPARED, programSelection, universitySelection, useSelection } from '@/lib/comparison/selection';
import { programChoice, setSignInReason, useKeptResults } from '@/lib/keptResults';
import { savePendingQuiz } from '@/lib/pendingQuiz';
import { ROUTES } from '@/lib/routes';
import { getUniversities, type University } from '@/services/universities';

function Programs() {
  const c = useCopy().comparison;
  const results = useKeptResults();
  const { selected } = useSelection(programSelection);
  const data = results?.comparison;

  if (!data?.programs.length || !results.snapshot) {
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
  /** The quiz is saved to the account after login or signup, and the student comes back here. */
  const prepareSignIn = () => {
    const { answers, matches, profileId, quizVersion } = results;
    savePendingQuiz({ quizType: 'extended', answers, matches, profileId, quizVersion });
    setSignInReason('downloads');
  };

  return (
    <>
      <p className="comparison-back"><Link to={ROUTES.quiz}>{c.page.toResults}</Link></p>
      <p>{c.intro.programs(MAX_COMPARED)} {c.scoreMeaning} <strong>{c.notAdmission}</strong></p>
      <SelectionStatus selection={programSelection} />
      <Slots selection={programSelection} choices={data.programs.map(programChoice)} />
      {programs.length === 0 ? (
        <p className="comparison-empty">{c.empty}</p>
      ) : (
        <>
          <div className="compared-programs" role="group" aria-label={c.listLabel.programs} tabIndex={0}>
            {programs.map((program) => <ComparedProgram key={program.program_id} program={program} results={data} />)}
          </div>
          <p className="comparison-small">{c.factsNote} {c.about.unknown} {c.rounded}</p>
        </>
      )}
      <ComparisonExports
        key={results.snapshot}
        data={data}
        selected={selected.map(({ id }) => id)}
        snapshot={results.snapshot}
        onSignIn={prepareSignIn}
      />
    </>
  );
}

function Universities() {
  const copy = useCopy();
  const c = copy.comparison;
  const results = useKeptResults();
  const { selected } = useSelection(universitySelection);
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
          <p>{c.intro.universities(MAX_COMPARED)}</p>
          <SelectionStatus selection={universitySelection} />
          <Slots selection={universitySelection} choices={choices} />
          {!universities && <p>{copy.universities.loading}</p>}
          {compared.length > 0 && (
            <>
              <div className="compared-programs" role="group" aria-label={c.listLabel.universities} tabIndex={0}>
                {compared.map((university) => (
                  <ComparedUniversity key={university.id} university={university} results={results?.comparison ?? null} />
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
            <TabsContent value="programs"><Programs /></TabsContent>
            <TabsContent value="universities"><Universities /></TabsContent>
          </Tabs>
        </div>
      </main>
      <Footer />
    </div>
  );
}
