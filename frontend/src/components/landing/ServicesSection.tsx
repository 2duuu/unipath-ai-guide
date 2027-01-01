import { Calculator, CalendarCheck, ChartColumn, FileCheck, MessageCircleMore, PenLine, Target, Video, type LucideIcon } from "lucide-react";
import { useCopy } from "@/i18n";
import { SERVICES, type ServiceId } from "@/lib/services";

/** In the order of the page. */
const ICONS: [ServiceId, LucideIcon][] = [
  ["quiz", Target],
  ["compare", ChartColumn],
  ["cost_calculator", Calculator],
  ["applications", CalendarCheck],
  ["documents", FileCheck],
  ["cv_letters", PenLine],
  ["ai_chat", MessageCircleMore],
  ["counselling", Video],
];

const ServicesSection = () => {
  const copy = useCopy();
  const t = copy.features;
  return (
    <section className="services">
      <div className="in">
        <h2 className="calm">{t.title}</h2>
        <p className="under calm">{t.subtitle}</p>
        <ul className="cards">
          {ICONS.map(([id, Icon]) => (
            <li key={id} className="calm">
              <Icon aria-hidden="true" />
              <h3>{t.services[id].title}</h3>
              <p>{t.services[id].description}</p>
              {SERVICES.find((service) => service.id === id)?.status === "coming_soon" && <span className="tag">{copy.services.soon}</span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default ServicesSection;
