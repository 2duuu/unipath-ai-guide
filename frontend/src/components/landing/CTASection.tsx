import { Link } from "react-router-dom";
import { ArrowRight, Calendar } from "lucide-react";
import { useCopy } from "@/i18n";
import { ROUTES } from "@/lib/routes";

/** "Book a free session", on the homepage and below the packages. */
const CTASection = () => {
  const t = useCopy().cta;
  return (
    <section className="book">
      <div className="in calm">
        <h2>{t.title}</h2>
        <p>{t.subtitle}</p>
        <div className="row">
          <Link className="btn go bk" to={`${ROUTES.contact}#session`}>
            <Calendar aria-hidden="true" />
            {t.book}
            <ArrowRight aria-hidden="true" />
          </Link>
          <Link className="btn glass" to={ROUTES.contact}>{t.contactUs}</Link>
        </div>
        <ul>{t.trust.map((item) => <li key={item}>{item}</li>)}</ul>
      </div>
    </section>
  );
};

export default CTASection;
