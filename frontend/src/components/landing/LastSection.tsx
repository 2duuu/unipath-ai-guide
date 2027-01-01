import { Link } from "react-router-dom";
import board from "@/assets/landing/board.svg";
import books from "@/assets/landing/books.svg";
import bulb from "@/assets/landing/bulb.svg";
import cap from "@/assets/landing/cap.svg";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useCopy } from "@/i18n";
import { ROUTES } from "@/lib/routes";

const LastSection = () => {
  const copy = useCopy();
  const [section, isOnScreen] = useOnScreen<HTMLElement>();
  return (
    <section className={`end light ${isOnScreen ? "" : "off"}`} ref={section}>
      <div className="in">
        {Object.entries({ cap, bulb, board, books }).map(([name, picture]) => (
          <div key={name} className={`o ${name}`}><img src={picture} alt="" /></div>
        ))}
        <h2>{copy.last.title}</h2>
        <p>{copy.last.subtitle}</p>
        <Link className="btn go" to={ROUTES.quiz}>{copy.common.startQuiz}</Link>
      </div>
    </section>
  );
};

export default LastSection;
