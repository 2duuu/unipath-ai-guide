import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCopy } from '@/i18n';
import { isServerAwake } from '@/services/health';

const SECOND = 1000;
const SHOW_AFTER = 3 * SECOND;
const REPEAT_AFTER = 3 * SECOND;
const STOP_AFTER = 90 * SECOND;
const AWAKE_FOR = 600 * SECOND;

/**
 * Wakes the server when the site opens, and says so if that takes long: on the free plan it sleeps
 * after 15 quiet minutes. Contract: docs/decisions/0038-hosting-on-free-plans.md
 */
const Status = () => {
  const t = useCopy();
  const { pathname } = useLocation();
  const [state, setState] = useState<'hidden' | 'starting' | 'unavailable'>('hidden');
  const lastAnswer = useRef(-Infinity);
  const box = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null); // while a check runs

  const check = useCallback(() => {
    if (stop.current || Date.now() - lastAnswer.current < AWAKE_FOR) return;
    const controller = new AbortController();
    let repeat: ReturnType<typeof setTimeout>;
    const end = () => {
      stop.current = null;
      controller.abort();
      [show, giveUp, repeat].forEach(clearTimeout);
    };
    const show = setTimeout(() => setState('starting'), SHOW_AFTER);
    const giveUp = setTimeout(() => {
      end();
      setState('unavailable');
    }, STOP_AFTER);
    const ask = async () => {
      const isAwake = await isServerAwake(controller.signal);
      if (controller.signal.aborted) return;
      if (isAwake) {
        end();
        lastAnswer.current = Date.now();
        setState('hidden');
      } else {
        repeat = setTimeout(ask, REPEAT_AFTER);
      }
    };
    stop.current = end;
    setState('hidden');
    void ask();
  }, []);

  useEffect(check, [check, pathname]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      stop.current?.();
    };
  }, [check]);

  return (
    // Sticky, not fixed: at the end of the page it has its own room, so it never hides the last controls.
    <div className={state === 'hidden' ? undefined : 'pointer-events-none sticky bottom-0 z-40 flex justify-center p-4'}>
      <div
        ref={box}
        tabIndex={-1}
        role="status"
        className={state === 'hidden' ? 'sr-only' : 'pointer-events-auto flex max-w-md flex-wrap items-center gap-3 rounded-lg outline-none border bg-background px-4 py-3 text-sm text-foreground shadow-lg'}
      >
        {state !== 'hidden' && <p>{t.serverStatus[state]}</p>}
        {state === 'unavailable' && <Button size="sm" variant="outline" onClick={() => {
          check();
          box.current?.focus(); // the button goes away
        }}>{t.common.tryAgain}</Button>}
      </div>
    </div>
  );
};

/** Nothing to wake where the API has the website's own address, as in development. */
const ServerStatus = () => (import.meta.env.VITE_API_BASE_URL ? <Status /> : null);

export default ServerStatus;
