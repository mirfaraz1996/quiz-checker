import { useEffect, useState } from 'preact/hooks';
import { saveError, subscribe } from '../store';
import { Home } from './Home';
import { SectionScreen } from './SectionScreen';
import { QuizScreen } from './QuizScreen';
import { KeyScreen } from './KeyScreen';
import { ReviewScreen } from './ReviewScreen';

export type Route =
  | { name: 'home' }
  | { name: 'section'; id: string }
  | { name: 'quiz'; id: string }
  | { name: 'key'; id: string }
  | { name: 'review'; id: string };

export interface Nav {
  open(route: Route): void;
  /** Swap the current screen, e.g. moving to the next student. */
  swap(route: Route): void;
  back(): void;
}

export function App() {
  const [, redraw] = useState(0);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  useEffect(() => subscribe(() => redraw((n) => n + 1)), []);
  const route = stack[stack.length - 1];
  useEffect(() => window.scrollTo(0, 0), [stack.length, (route as { id?: string }).id]);

  const nav: Nav = {
    open: (r) => setStack((s) => [...s, r]),
    swap: (r) => setStack((s) => [...s.slice(0, -1), r]),
    back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
  };

  const screen = () => {
    switch (route.name) {
      case 'home':
        return <Home nav={nav} />;
      case 'section':
        return <SectionScreen key={route.id} id={route.id} nav={nav} />;
      case 'quiz':
        return <QuizScreen key={route.id} id={route.id} nav={nav} />;
      case 'key':
        return <KeyScreen key={route.id} id={route.id} nav={nav} />;
      case 'review':
        return <ReviewScreen key={route.id} id={route.id} nav={nav} />;
    }
  };

  return (
    <>
      {saveError && <div class="banner" role="alert">{saveError}</div>}
      {screen()}
    </>
  );
}
