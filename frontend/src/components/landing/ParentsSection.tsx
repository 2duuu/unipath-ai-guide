import { Check } from "lucide-react";
import { useCopy } from "@/i18n";

const ParentsSection = () => {
  const copy = useCopy();
  const t = copy.parents;
  const { money } = copy.format;
  return (
    <section className="parents">
      <div className="in">
        <div className="calm">
          <h2>{t.title}</h2>
          <p className="under">{t.subtitle}</p>
          <ul>
            {Object.values(t.points).map((point) => <li key={point}><Check aria-hidden="true" />{point}</li>)}
          </ul>
        </div>
        <div className="calm">
          <div className="bill">
            <div className="paper">
              <h3>{t.bill.title}</h3>
              <p className="sub">{copy.example.fields.computing}, {copy.example.university}</p>
              <dl>
                <div><dt>{t.bill.tuition}</dt><dd>{money(2500)}</dd></div>
                <div><dt>{t.bill.room}</dt><dd>{money(6000)}</dd></div>
                <div><dt>{t.bill.food}</dt><dd>{money(3400)}</dd></div>
                <div className="unk"><dt>{t.bill.deposit}</dt><dd>{t.bill.unknown}</dd></div>
                <div className="tot"><dt>{t.bill.total}</dt><dd>{money(11900)}</dd></div>
              </dl>
            </div>
            <p className="pin">{copy.example.invented}</p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default ParentsSection;
