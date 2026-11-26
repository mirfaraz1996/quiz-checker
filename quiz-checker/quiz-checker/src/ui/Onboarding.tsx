/** Three screens shown on first launch. */
import { useRef, useState } from 'preact/hooks';
import { haptic } from '../device';
import { setSetting } from '../store';
import { drag } from './gestures';
import { setCover } from './overlay';
import { loadSample } from './sampleActions';

const SLIDES = [
  {
    title: 'Scan the whole stack',
    text: 'Point the camera at each answer sheet. The pages are found and straightened for you.',
    art: (
      <div class="art art-scan">
        <div class="art-paper"><i /><i /><i /><b /><b /><b /><b /><b /><b /><b /><b /></div>
        <span />
      </div>
    ),
  },
  {
    title: 'Names and answers, read',
    text: 'Set the key once. Each box is read and marked, and anything unclear is flagged for you.',
    art: (
      <div class="art art-read">
        {['B', 'D', 'A', 'C', 'B', 'A'].map((l, i) => (
          <b key={i} class={i === 3 ? 'unsure' : i === 4 ? 'wrong' : 'right'} style={{ animationDelay: `${i * 120}ms` }}>{l}</b>
        ))}
      </div>
    ),
  },
  {
    title: 'See how the class did',
    text: 'Averages, hard questions and a gradebook you can send to a spreadsheet.',
    art: (
      <div class="art art-chart">
        {[38, 62, 50, 78, 92].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />)}
      </div>
    ),
  },
];

export function Onboarding({ onClose }: { onClose?: () => void }) {
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const last = at === SLIDES.length - 1;
  const finish = () => {
    haptic('success');
    if (onClose) onClose();
    else setSetting({ onboarded: true });
  };
  const go = (i: number) => setAt(Math.max(0, Math.min(SLIDES.length - 1, i)));
  const swipe = drag({
    axis: 'x',
    move: (dx) => {
      track.current!.style.transition = 'none';
      const edge = (at === 0 && dx > 0) || (last && dx < 0);
      track.current!.style.transform = `translateX(calc(${-100 * at}% + ${edge ? dx / 4 : dx}px))`;
    },
    end: (dx, _, vx) => {
      const next = Math.max(0, Math.min(SLIDES.length - 1, at + (dx < -60 || vx < -0.4 ? 1 : dx > 60 || vx > 0.4 ? -1 : 0)));
      track.current!.style.transition = '';
      track.current!.style.transform = `translateX(${-100 * next}%)`;
      go(next);
    },
  });
  return (
    <div class="layer onboarding" role="dialog" aria-label="Introduction">
      <button class="skip" onClick={finish}>{onClose ? 'Close' : 'Skip'}</button>
      <div class="slides" {...swipe}>
        <div class="slides-track" ref={track} style={{ transform: `translateX(${-100 * at}%)` }}>
          {SLIDES.map((s, i) => (
            <section key={i} class={i === at ? 'on' : ''} aria-hidden={i !== at}>
              {i === at ? s.art : <div class="art" />}
              <h2>{s.title}</h2>
              <p>{s.text}</p>
            </section>
          ))}
        </div>
      </div>
      <div class="dots">
        {SLIDES.map((_, i) => <button key={i} class={i === at ? 'on' : ''} aria-label={`Slide ${i + 1}`} onClick={() => go(i)} />)}
      </div>
      <div class="onboarding-actions">
        <button class="btn primary" onClick={() => (last ? finish() : (haptic(), go(at + 1)))}>{last ? 'Get started' : 'Next'}</button>
        <button class="btn plain" style={{ visibility: last && !onClose ? 'visible' : 'hidden' }} onClick={loadSample}>
          Explore with sample data
        </button>
      </div>
    </div>
  );
}

export const openTour = () => setCover(() => <Onboarding onClose={() => setCover(null)} />);
