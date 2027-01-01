import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Brain, Database, FileText, Gift, Target } from "lucide-react";
import { AiSphere } from "@/components/landing/AiSphere";
import { PublicPage } from "@/components/layout/PublicPage";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useCopy } from "@/i18n";
import { prefersStill } from "@/lib/motion";
import { ROUTES } from "@/lib/routes";
import "@/components/landing/ai-page.css";

const ICONS = [FileText, Brain, Database, Target, Gift];
/** How long each step plays. The line to the next step in ai-page.css takes as long. */
const STEP_TIME = 6000;

const HowItWorks = () => {
  const t = useCopy().howItWorks;
  // `presses` starts the time again, also when the step that is on is pressed.
  const [{ step, presses }, setState] = useState(() => ({ step: prefersStill() ? ICONS.length - 1 : 0, presses: 0 }));
  const [picture, isOnScreen] = useOnScreen<HTMLDivElement>(0.3);

  useEffect(() => {
    if (!isOnScreen || prefersStill()) return;
    const timer = setTimeout(() => setState((now) => ({ ...now, step: (now.step + 1) % ICONS.length })), STEP_TIME);
    return () => clearTimeout(timer);
  }, [step, presses, isOnScreen]);

  return (
    <PublicPage>
      <div className="ai-page">
        <section className="aihead">
          <div className="in">
            <h1>{t.titleBefore} {t.titleHighlight} {t.titleAfter}</h1>
            <p className="under">{t.subtitle}</p>
          </div>
        </section>
        <section className={`aisteps ${isOnScreen ? "" : "off"}`}>
          <div className="in">
            <div className="side" aria-hidden="true" ref={picture}>
              <AiSphere step={step} faculty={t.picture.faculty} score={t.picture.score} />
            </div>
            <ol>
              {t.steps.map(({ title, description }, index) => {
                const Icon = ICONS[index];
                return (
                  <li key={index} className={index === step ? "now" : index < step ? "done" : undefined}>
                    <button
                      type="button"
                      className="ic"
                      aria-labelledby={`step-${index + 1}`}
                      aria-current={index === step ? "step" : undefined}
                      onClick={() => setState((now) => ({ step: index, presses: now.presses + 1 }))}
                    >
                      <Icon aria-hidden="true" />
                    </button>
                    <div>
                      <p className="nr">{t.step(String(index + 1))}</p>
                      <h2 id={`step-${index + 1}`}>{title}</h2>
                      <p>{description}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
        <section className="end">
          <div className="in">
            <h2>{t.ready}</h2>
            <p>{t.readyText}</p>
            <Link className="btn go" to={ROUTES.quiz}>{t.cta}</Link>
          </div>
        </section>
      </div>
    </PublicPage>
  );
};

export default HowItWorks;
