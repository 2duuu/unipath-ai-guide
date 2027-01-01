import { useEffect, useRef } from "react";
import { startSphere, type Words } from "@/components/landing/sphere";
import { prefersStill } from "@/lib/motion";

/** The sphere of "How does our AI work?" in this step, from 0. */
export function AiSphere({ step, faculty, score }: { step: number } & Words) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sphere = useRef<ReturnType<typeof startSphere> | null>(null);
  const latest = useRef({ step, words: { faculty, score } });
  latest.current = { step, words: { faculty, score } };

  useEffect(() => {
    const started = startSphere(canvas.current!, prefersStill(), latest.current.step, latest.current.words);
    sphere.current = started;
    return () => started.stop();
  }, []);
  useEffect(() => sphere.current?.show(step, { faculty, score }), [step, faculty, score]);

  return <canvas ref={canvas} className="net" />;
}
