import { Link } from "react-router-dom";
import { Check, Cpu, GitBranch, TrendingUp, UserCheck } from "lucide-react";
import student from "@/assets/landing/student.webp";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useCopy } from "@/i18n";
import { ROUTES } from "@/lib/routes";

const ICONS = [GitBranch, UserCheck, TrendingUp];

/** The owner keeps these texts for now. They are checked before the site opens (docs/decisions/0039-new-look.md). */
const AISection = () => {
  const t = useCopy().ai;
  const [picture, isOnScreen] = useOnScreen<HTMLDivElement>();
  return (
    <section className="guide" id="ai" tabIndex={-1}>
      <div className="in">
        <div className="calm">
          <div className={`pic ${isOnScreen ? "" : "off"}`} ref={picture}>
            <img src={student} width="1200" height="800" loading="lazy" alt={t.imageAlt} />
            <i className="eye" />
            <i className="eye r" />
          </div>
        </div>
        <div>
          <p className="tech calm"><Cpu aria-hidden="true" />{t.badge}</p>
          <h2 className="calm">{t.title}</h2>
          <p className="under calm">{t.subtitle}</p>
          <ul>
            {t.items.map(({ title, description }, index) => {
              const Icon = ICONS[index];
              return (
                <li key={index} className="calm">
                  <Icon aria-hidden="true" />
                  <div>
                    <h3>{title}</h3>
                    <p>{description}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          <Link className="btn quiet more" to={ROUTES.howItWorks}>{t.seeHow}</Link>
          <ul className="safe calm">
            {t.badges.map((badge) => <li key={badge}><Check aria-hidden="true" />{badge}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
};

export default AISection;
