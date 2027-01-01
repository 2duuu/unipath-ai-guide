import { useEffect, useRef } from "react";
import { ChartNoAxesColumn, Euro, PenLine, Send, SquareCheckBig } from "lucide-react";
import { useCopy } from "@/i18n";
import { prefersStill } from "@/lib/motion";

const ROAD = "M120 352C200 330 270 356 360 336S500 300 600 300 750 268 840 240s150-30 240-58";
/** Where the five stops are on the road, from the left. */
const STOPS = [120, 360, 600, 840, 1080];
/** How long the whole road takes, in milliseconds, however fast the page is scrolled. */
const PACE = 9000;
/** The student stops here, in front of the university. */
const DOOR = 0.875;
const PHONE = 760;

/** Lets the student walk as far as the page is scrolled. Returns what ends it. */
function walkWithScroll(section: HTMLElement, trail: SVGPathElement, walker: SVGGElement, dots: Element[]) {
  const stops = [...section.querySelectorAll("li")];
  // A browser without this has no moving student, but all the words.
  if (!trail.getTotalLength) {
    stops.forEach((stop) => stop.classList.add("on"));
    return () => {};
  }
  const isStill = prefersStill();
  const length = trail.getTotalLength();
  trail.style.strokeDasharray = String(length);
  let far = isStill ? 1 : 0;
  let last = 0;
  let frame = 0;

  const turn = (limb: string, degrees: number, joint: number) =>
    walker.querySelector(`[data-limb=${limb}]`)!.setAttribute("transform", `rotate(${degrees} 0 ${joint})`);
  const place = () => {
    trail.style.strokeDashoffset = String(length * (1 - far));
    const reached = trail.getPointAtLength(length * far).x;
    const at = trail.getPointAtLength(length * Math.min(far, DOOR));
    const isPhone = window.innerWidth <= PHONE;
    const size = isPhone ? 1.7 : 1;
    const hasArrived = far >= DOOR;
    const swing = hasArrived ? 9 : Math.sin(at.x / (16 * size)) * 24;
    walker.setAttribute("transform", `translate(${at.x} ${at.y - 4}) scale(${size})`);
    turn("legA", swing, -42);
    turn("legB", -swing, -42);
    turn("armA", hasArrived ? -118 : -swing, -72); // it waves
    turn("armB", swing, -72);
    STOPS.forEach((stop, index) => {
      const isReached = far > 0 && reached >= stop - 2;
      dots[index].setAttribute("fill", isReached ? "#f9c423" : "#8fb9e2");
      // On a phone the steps are a list below the picture.
      const isOn = isPhone && !isStill ? stops[index].getBoundingClientRect().top < window.innerHeight * 0.72 : isReached;
      if (isOn) stops[index].classList.add("on");
    });
  };
  const goal = () => {
    const { top } = trail.ownerSVGElement!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (window.innerHeight * 0.85 - top) / (window.innerHeight * 0.45)));
  };
  const step = (time: number) => {
    far = Math.min(goal(), far + Math.min(50, time - last) / PACE);
    last = time;
    place();
    frame = far < goal() ? requestAnimationFrame(step) : 0;
  };
  const walk = () => {
    if (isStill || far >= goal()) place();
    else if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(step);
    }
  };
  walk();
  window.addEventListener("scroll", walk, { passive: true });
  window.addEventListener("resize", walk);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", walk);
    window.removeEventListener("resize", walk);
  };
}

const PathSection = () => {
  const t = useCopy().path;
  const section = useRef<HTMLElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const walker = useRef<SVGGElement>(null);
  const dots = useRef<SVGGElement>(null);
  useEffect(() => walkWithScroll(section.current!, trail.current!, walker.current!, [...dots.current!.children]), []);

  const steps = [
    { icon: SquareCheckBig, ...t.quiz },
    { icon: ChartNoAxesColumn, ...t.compare },
    { icon: Euro, ...t.costs },
    { icon: PenLine, ...t.letters },
    { icon: Send, ...t.apply },
  ];
  return (
    <section className="path" ref={section}>
      <div className="in">
        <h2 className="calm">{t.title}</h2>
        <p className="under calm">{t.subtitle}</p>
        <svg className="scene" viewBox="0 0 1200 400" aria-hidden="true">
          <circle cx="190" cy="92" r="42" fill="#f9c423"/>
          <path d="M-900 330C-200 190 160 200 420 270S900 90 1300 130s500 60 900 40V400H-900z" fill="#cfe5fa"/>
          <path d="M-900 370C-300 300 100 350 380 330S820 200 1080 172s600 80 1100 60V400H-900z" fill="#a9d0f5"/>
          <path d="M-900 400C-200 372 300 400 560 372S960 292 1200 300s600 20 1000 10V402H-900z" fill="#86bcee"/>
          <g transform="translate(1005 58)">
            <path d="M75-34v36" stroke="#1261b0" strokeWidth="3"/>
            <path d="M76-34l30 9-30 9z" fill="#f9c423"/>
            <path d="M0 38 75 0l75 38z" fill="#1261b0"/>
            <path d="M8 38h134v82H8z" fill="#fff"/>
            <path d="M75 38h67v82H75z" fill="#eaf3fc"/>
            <g fill="#5aa9f2">
              <path d="M20 52h11v58H20zM41 52h11v58H41zM98 52h11v58H98zM119 52h11v58h-11z"/>
            </g>
            <path d="M63 120V80a12 12 0 0 1 24 0v40z" fill="#1261b0"/>
            <path d="M-4 118h158v8H-4z" fill="#1261b0"/>
          </g>
          <path d={ROAD} fill="none" stroke="#fff" strokeWidth="12" strokeLinecap="round"/>
          <path ref={trail} d={ROAD} fill="none" stroke="#f9c423" strokeWidth="12" strokeLinecap="round"/>
          <g ref={dots} fill="#8fb9e2" stroke="#fff" strokeWidth="5">
            <circle cx="120" cy="352" r="15"/>
            <circle cx="360" cy="336" r="15"/>
            <circle cx="600" cy="300" r="15"/>
            <circle cx="840" cy="240" r="15"/>
            <circle cx="1080" cy="182" r="15"/>
          </g>
          <g ref={walker}>
            <g strokeLinecap="round" strokeLinejoin="round">
              <g data-limb="armB">
                <path d="M0-72 -9-50" stroke="#e8b68f" strokeWidth="8"/>
                <path d="M0-73 -5-61" stroke="#1b6fc8" strokeWidth="11"/>
              </g>
              <g data-limb="legB">
                <path d="M0-42V-7" stroke="#152a45" strokeWidth="12"/>
                <path d="M-2-4h12" stroke="#fff" strokeWidth="8"/>
              </g>
              <path d="M-26-76a9 9 0 0 1 9-9h10v42h-12a8 8 0 0 1-8-8z" fill="#2c9f70"/>
              <path d="M-26-62h9v14h-8z" fill="#23805a"/>
              <path d="M-10-78a10 10 0 0 1 10-9h3a10 10 0 0 1 10 10v37h-23z" fill="#3b95ef"/>
              <path d="M-5-86c-5 12-5 24-3 34" stroke="#23805a" strokeWidth="4" fill="none"/>
              <g data-limb="legA">
                <path d="M0-42V-7" stroke="#213c60" strokeWidth="12"/>
                <path d="M-2-4h12" stroke="#fff" strokeWidth="8"/>
              </g>
              <path d="M2-90v6" stroke="#e8b68f" strokeWidth="9"/>
              <circle cx="3" cy="-104" r="17" fill="#f7cba6"/>
              <path d="M-13-98c-7-16 2-27 16-27 12 0 19 7 18 17-7-2-14-3-20-8-1 6-5 8-7 9 0 4-2 7-7 9z" fill="#5b3418"/>
              <circle cx="-5" cy="-102" r="4" fill="#efb88f"/>
              <circle cx="12" cy="-104" r="2.2" fill="#152a45"/>
              <path d="M9-96c3 2.5 6 2 8 0" stroke="#a65a34" strokeWidth="2" fill="none"/>
              <g data-limb="armA">
                <path d="M0-72V-48" stroke="#f7cba6" strokeWidth="8"/>
                <path d="M0-73V-60" stroke="#2079d6" strokeWidth="12"/>
              </g>
            </g>
          </g>
        </svg>
      </div>
      <div className="land">
        <div className="in">
          <ol>
            {steps.map(({ icon: Icon, title, description }, index) => (
              <li key={index}>
                <Icon aria-hidden="true" />
                <h3>{title}</h3>
                <p>{description}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
};

export default PathSection;
