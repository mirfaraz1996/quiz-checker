/** Three screens shown on first launch, one for each part of the app. */
import { useRef, useState } from 'preact/hooks';
import { haptic } from '../device';
import { setSetting } from '../store';
import { drag } from './gestures';
import { setCover } from './overlay';
import { loadSample } from './sampleActions';

const SLIDES = [
  {
    title: 'Mark quizzes from photos',
    text: 'Scan the answer sheets, set the key once, and check only what was unclear.',
    art: (
      <div class="art art-scan">
        <div class="art-paper"><i /><i /><i /><b /><b /><b /><b /><b /><b /><b /><b /></div>
        <span />
      </div>
    ),
  },
  {
    title: 'Know where to be',
    text: 'Import the timetable PDF for your classes, rooms, reminders and who is free.',
    art: (
      <div class="art art-day">
        {['#4b5bf0', '#12b76a', '#f2a20c'].map((colour, i) => (
          <div key={colour} style={{ borderColor: colour, animationDelay: `${i * 130}ms` }}>
            <i />
            <i />
          </div>
        ))}
      </div>
    ),
  },
  {
    title: 'Take attendance by QR',
    text: 'Students scan the class screen. You see who is absent, correct any mark, then save it in SAP.',
    art: (
      <div class="art art-roll">
        {[true, false, true, true].map((here, i) => (
          <div key={i} class={here ? '' : 'off'} style={{ animationDelay: `${i * 110}ms` }}>
            <i />
            <b />
            <em>{here ? 'Present' : 'Absent'}</em>
          </div>
        ))}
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
