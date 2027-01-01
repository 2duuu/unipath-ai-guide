import { useEffect, useState, type CSSProperties, type PointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Sparkles } from "lucide-react";
import books from "@/assets/landing/books.svg";
import bulb from "@/assets/landing/bulb.svg";
import cap from "@/assets/landing/cap.svg";
import clock from "@/assets/landing/clock.svg";
import robot from "@/assets/landing/robot.webp";
import { JumpLink } from "@/components/landing/JumpLink";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useCopy } from "@/i18n";
import { prefersStill } from "@/lib/motion";
import { ROUTES } from "@/lib/routes";

/** How far a floating thing leans towards the pointer. */
const lean = (distance: number) => ({ "--d": `${distance}px` }) as CSSProperties;

const HeroSection = () => {
  const copy = useCopy();
  const t = copy.hero;
  const navigate = useNavigate();
  const [hasStartedQuiz, setHasStartedQuiz] = useState(false);
  const [sky, isOnScreen] = useOnScreen<HTMLDivElement>();

  useEffect(() => {
    setHasStartedQuiz(localStorage.getItem("quizStarted") === "true");
  }, []);

  const openQuiz = () => {
    if (hasStartedQuiz) {
      // Clear quiz progress and restart
      localStorage.removeItem("quizStarted");
      localStorage.removeItem("quizProgress");
    }
    navigate(ROUTES.quiz);
  };

  const followPointer = ({ clientX, clientY, pointerType }: PointerEvent) => {
    if (pointerType !== "mouse" || prefersStill()) return;
    sky.current?.style.setProperty("--x", String(clientX / window.innerWidth - 0.5));
    sky.current?.style.setProperty("--y", String(clientY / window.innerHeight - 0.5));
  };

  return (
    <section className="hero" onPointerMove={followPointer}>
      <div className="in">
        <div>
          <JumpLink to="ai" className="badge"><Sparkles aria-hidden="true" />{t.badge}</JumpLink>
          <h1>
            {t.titleBefore}{" "}
            <span className="mark">
              {t.titleHighlight}
              <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9C50 2 150 2 197 9" /></svg>
            </span>{" "}
            {t.titleAfter}
          </h1>
          <p className="lead">{t.subtitle}</p>
          <div className="row">
            <button type="button" className="btn go" onClick={openQuiz}>{hasStartedQuiz ? t.restartQuiz : t.startQuiz}</button>
            <JumpLink to="example" className="btn quiet">{t.seeExample}</JumpLink>
          </div>
          <p className="small-print">{t.free}</p>
          <ul className="stats">
            {t.stats.map(({ value, label }) => <li key={label}><b>{value}</b> {label}</li>)}
          </ul>
        </div>

        <div className={`sky ${isOnScreen ? "" : "off"}`} ref={sky}>
          <svg className="disc" viewBox="0 0 600 600" aria-hidden="true">
            <defs>
              <linearGradient id="sky-blue" x2="0" y2="1">
                <stop stopColor="#5fb2fb"/>
                <stop offset="1" stopColor="#cbe6fd"/>
              </linearGradient>
              <clipPath id="sky-round">
                <circle cx="300" cy="300" r="252"/>
              </clipPath>
            </defs>
            <circle cx="300" cy="300" r="252" fill="url(#sky-blue)"/>
            <g clipPath="url(#sky-round)" fill="#fff">
              <path className="drift" opacity=".55" d="M70 190h150a26 26 0 0 0-8-51 44 44 0 0 0-82-14 34 34 0 0 0-52 24 21 21 0 0 0-8 41z"/>
              <path className="drift slow" opacity=".7" d="M400 330h170a28 28 0 0 0-6-55 50 50 0 0 0-94-14 36 36 0 0 0-56 24 23 23 0 0 0-14 45z"/>
              <path opacity=".9" d="M0 600V486c40-34 88-30 112-4 26-44 98-44 122 0 30-34 86-28 104 6 26-40 92-38 112 0 30-28 90-26 150 10v102z"/>
            </g>
            <path d="M36 372C-30 250 120 92 330 84S640 214 566 330" fill="none" stroke="#2079d6" strokeWidth="2.5" strokeDasharray="2 11" strokeLinecap="round" opacity=".6"/>
          </svg>
          <div className="o cap" style={lean(-26)}><img src={cap} alt="" /></div>
          <div className="o bulb" style={lean(-18)}><img src={bulb} alt="" /></div>
          <span className="shade" />
          <div className="o bot" style={lean(10)}>
            <div className="body">
              <img src={robot} alt={t.robotAlt} width="956" height="1416" />
              <i className="eye" />
              <i className="eye r" />
            </div>
          </div>
          <div className="o books" style={lean(24)}><img src={books} alt="" /></div>
          <div className="o clock" style={lean(-22)}><img src={clock} alt="" /></div>
          <div className="o chip c1" style={lean(34)}><p><b>{copy.example.taught}</b></p></div>
          <div className="o chip c2" style={lean(30)}>
            <p>{copy.example.fields.computing} <b>{t.yearly(copy.format.money(11900))}</b></p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
