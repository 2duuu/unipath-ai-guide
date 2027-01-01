import { useState, useEffect } from "react";
import { Award, Loader2, Lock, MapPin, Percent, Search, Sparkles, Users, Wallet, X } from "lucide-react";
import { PublicPage } from "@/components/layout/PublicPage";
import { Button } from "@/components/ui/button";
import { getPackageInfo } from "@/services/packages";
import { PackageInfo, PackageTier } from "@/lib/packages";
import { useNavigate } from "react-router-dom";
import { TrackDeadline } from "@/components/applications/TrackDeadline";
import { CompareButton, CompareLink, LimitMessage, SelectionStatus } from "@/components/comparison/controls";
import { countryText } from "@/lib/comparison/programFacts";
import { universitySelection, useSelection } from "@/lib/comparison/selection";
import { getUniversities, type University } from "@/services/universities";
import { useCopy, useLanguage } from "@/i18n";
import { ROUTES } from "@/lib/routes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Filter value meaning "no filter". Kept separate from the visible label. */
const ALL = "__all__";

/** Public or private, and the national rank, if they are known. */
const UniversityTags = ({ university: { type, national_rank } }: { university: University }) => {
  const t = useCopy().universities;
  if (!type && !national_rank) return null;
  return (
    <div className="tags">
      {type && <span>{type === "public" ? t.public : t.private}</span>}
      {national_rank && <span className="rk">{t.nationalRank(national_rank)}</span>}
    </div>
  );
};

const Faculties = () => {
  const en = useCopy();
  const language = useLanguage();
  const describe = (university: University) =>
    university.description_translations?.[language] ?? university.description;
  const fieldTranslations = en.universities.fields;
  const t = en.universities;

  /** The tuition for a year, or null if it is unknown. */
  const tuitionOf = ({ tuition_annual_ron: ron, tuition_annual_eur: eur }: University) =>
    ron ? t.amount(en.format.number(ron), "RON") : eur ? t.amount(en.format.number(eur), "EUR") : null;

  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCity, setSelectedCity] = useState(ALL);
  const [selectedDomain, setSelectedDomain] = useState(ALL);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedUniversity, setSelectedUniversity] = useState<University | null>(null);
  const [packageInfo, setPackageInfo] = useState<PackageInfo | null>(null);
  const [packageLoading, setPackageLoading] = useState(true);
  const [showLockedDialog, setShowLockedDialog] = useState(false);

  const { selected: compared } = useSelection(universitySelection);
  useEffect(() => universitySelection.quiet(), []);

  // Fetch universities from API
  useEffect(() => {
    const fetchUniversities = async () => {
      try {
        setLoading(true);
        setUniversities(await getUniversities());
        setLoadFailed(false);
      } catch (err) {
        console.error('Error fetching universities:', err);
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    };

    fetchUniversities();
  }, []);

  // Fetch package info
  useEffect(() => {
    const fetchPackageInfo = async () => {
      try {
        setPackageLoading(true);
        const info = await getPackageInfo();
        setPackageInfo(info);
      } catch (err) {
        console.error('Error fetching package info:', err);
        // Set free tier as default if not logged in or error
        setPackageInfo({
          package_tier: PackageTier.FREE,
          purchased_at: null,
          expires_at: null,
          features: []
        });
      } finally {
        setPackageLoading(false);
      }
    };

    fetchPackageInfo();
  }, []);

  const hasActivePackage = packageInfo && packageInfo.package_tier !== PackageTier.FREE;

  const handleAICompatibility = (university: University) => {
    if (!hasActivePackage) {
      // Show locked dialog instead of direct redirect
      setShowLockedDialog(true);
    } else {
      // TODO: Implement AI compatibility feature
      alert(t.aiComingSoon(university.name));
    }
  };

  const handleUpgradeClick = () => {
    setShowLockedDialog(false);
    navigate(ROUTES.packages);
  };

  // Get unique cities from universities
  const cities = [ALL, ...Array.from(new Set(universities.map(u => u.city).filter(Boolean))).sort()];
  
  // Get unique domains from universities
  const domains = [ALL, ...Array.from(new Set(
    universities.flatMap(u => u.program_fields.map(f => fieldTranslations[f] || f))
  )).sort()];

  const search = searchQuery.trim().toLowerCase();
  const foundPrograms = ({ programs }: University) =>
    search ? programs.filter(({ name }) => name.toLowerCase().includes(search)) : [];

  const filteredUniversities = universities.filter((university) => {
    const matchesSearch = university.name.toLowerCase().includes(search) ||
      university.name_en.toLowerCase().includes(search) ||
      foundPrograms(university).length > 0;
    const matchesCity = selectedCity === ALL || university.city === selectedCity;
    const matchesDomain = selectedDomain === ALL || 
      university.program_fields.some(f => (fieldTranslations[f] || f) === selectedDomain);
    return matchesSearch && matchesCity && matchesDomain;
  });

  return (
    <PublicPage>
      <section className="aihead">
        <div className="in">
          <h1>{t.titleBefore} <span className="hl">{t.titleHighlight}</span> {t.titleAfter}</h1>
          <p className="under">{t.subtitle}</p>

          <div className="finder">
            <div className="find">
              <Search aria-hidden="true" />
              <input
                type="text"
                placeholder={t.searchPlaceholder}
                aria-label={t.searchLabel}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select value={selectedCity} onChange={(e) => setSelectedCity(e.target.value)} aria-label={t.cityFilterLabel}>
              {cities.map((city) => (
                <option key={city} value={city}>{city === ALL ? t.all : city}</option>
              ))}
            </select>
            <select value={selectedDomain} onChange={(e) => setSelectedDomain(e.target.value)} aria-label={t.fieldFilterLabel}>
              {domains.map((domain) => (
                <option key={domain} value={domain}>{domain === ALL ? t.all : domain}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="list">
        <div className="in">
          {loading ? (
            <p className="none"><Loader2 className="inline w-6 h-6 mr-3 animate-spin" aria-hidden="true" />{t.loading}</p>
          ) : loadFailed ? (
            <div className="none">
              <p className="mb-4 text-red-700">{t.loadError}</p>
              <button type="button" className="btn blue" onClick={() => window.location.reload()}>{en.common.tryAgain}</button>
            </div>
          ) : (
            <>
              <p className="found">{t.found(filteredUniversities.length)}</p>
              <ul className="unis">
                {filteredUniversities.map((university) => (
                  <li key={university.id}>
                    <UniversityTags university={university} />
                    <h3 className="font-display">{university.name}</h3>
                    <p className="line-clamp-3">{describe(university) || countryText(en, university.country)}</p>
                    {foundPrograms(university).length > 0 && (
                      <p><b>{t.matchingPrograms}</b> {foundPrograms(university).map(({ name }) => name).join(", ")}</p>
                    )}
                    <div className="meta">
                      <span><MapPin aria-hidden="true" />{university.city}</span>
                      {university.student_count && <span><Users aria-hidden="true" />{t.students(en.format.number(university.student_count))}</span>}
                      <span><Award aria-hidden="true" />{t.programs(university.programs_count)}</span>
                      {tuitionOf(university) && <span><Wallet aria-hidden="true" />{t.tuition} {tuitionOf(university)}{t.perYear}</span>}
                    </div>
                    <div className="acts">
                      <CompareButton
                        selection={universitySelection}
                        choice={{ id: university.id, name: university.name, label: university.name }}
                      />
                      <button type="button" className="btn blue" onClick={() => setSelectedUniversity(university)}>{t.viewDetails}</button>
                      <button type="button" className="btn ai" onClick={() => handleAICompatibility(university)} disabled={packageLoading}>
                        {hasActivePackage ? <Sparkles aria-hidden="true" /> : <Lock aria-hidden="true" />}
                        {t.aiCompatibility}{!hasActivePackage && ` ${en.common.premium}`}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              {filteredUniversities.length === 0 && (
                <div className="none">
                  <p>{t.noResults}</p>
                  <p>{t.noResultsHint}</p>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <div className="comparison-bar">
        <SelectionStatus selection={universitySelection} />
        <LimitMessage selection={universitySelection} />
        {compared.length > 0 && <CompareLink selection={universitySelection} />}
      </div>

      {/* University Details Modal */}
      {selectedUniversity && (
        <div className="fixed inset-0 bg-[#0f1c2c99] z-50 flex items-center justify-center p-4">
          <div className="details">
            <button type="button" className="close" onClick={() => setSelectedUniversity(null)} aria-label={t.closeDetails}>
              <X aria-hidden="true" />
            </button>
            <div className="dl">
              <div>
                <h2>{selectedUniversity.name}</h2>
                <p>{selectedUniversity.city}, {countryText(en, selectedUniversity.country)}</p>
                <UniversityTags university={selectedUniversity} />
              </div>

              <div>
                <h3>{t.description}</h3>
                <p>{describe(selectedUniversity) || t.noDetails}</p>
              </div>

              <div className="kv">
                {selectedUniversity.student_count && (
                  <div><Users aria-hidden="true" />{t.studentCount} <b>{en.format.number(selectedUniversity.student_count)}</b></div>
                )}
                <div><Award aria-hidden="true" />{t.studyPrograms} <b>{selectedUniversity.programs_count}</b></div>
                {selectedUniversity.acceptance_rate && (
                  <div><Percent aria-hidden="true" />{t.acceptanceRate} <b>{(selectedUniversity.acceptance_rate * 100).toFixed(1)}%</b></div>
                )}
                {tuitionOf(selectedUniversity) && (
                  <div><Wallet aria-hidden="true" />{t.annualTuition} <b>{tuitionOf(selectedUniversity)}</b></div>
                )}
              </div>

              {selectedUniversity.programs.length > 0 && (
                <div>
                  <h3>{t.studyPrograms}</h3>
                  <ul className="track-programs">
                    {selectedUniversity.programs.map(({ id, name, application_deadlines }) => (
                      <li key={id}>
                        <span>{name}</span>
                        <TrackDeadline programId={id} program={name} university={selectedUniversity.name} deadlines={application_deadlines} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedUniversity.program_fields.length > 0 && (
                <div>
                  <h3>{t.fieldsOfStudy}</h3>
                  <div className="tags">
                    {selectedUniversity.program_fields.map((field) => <span key={field}>{fieldTranslations[field] || field}</span>)}
                  </div>
                </div>
              )}

              {selectedUniversity.website && (
                <a className="site" href={selectedUniversity.website} target="_blank" rel="noopener noreferrer">{t.visitWebsite}</a>
              )}

              <button type="button" className="btn blue" onClick={() => setSelectedUniversity(null)}>{en.common.close}</button>
            </div>
          </div>
        </div>
      )}

      {/* Locked Feature Dialog */}
      <Dialog open={showLockedDialog} onOpenChange={setShowLockedDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center justify-center w-12 h-12 mx-auto mb-4 rounded-full bg-amber-500/10">
              <Lock className="w-6 h-6 text-amber-600" />
            </div>
            <DialogTitle className="text-center">{t.lockedTitle}</DialogTitle>
            <DialogDescription className="text-center pt-2">
              {t.lockedText}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col sm:flex-col gap-2 sm:gap-2">
            <Button onClick={handleUpgradeClick} className="w-full">
              {en.common.upgradeToPremium}
            </Button>
            <Button variant="outline" onClick={() => setShowLockedDialog(false)} className="w-full">
              {en.common.maybeLater}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PublicPage>
  );
};

export default Faculties;
