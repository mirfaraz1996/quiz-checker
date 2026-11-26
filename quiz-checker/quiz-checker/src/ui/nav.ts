import { createContext } from 'preact';
import { useContext } from 'preact/hooks';

export type Tab = 'home' | 'classes' | 'reports' | 'settings';

export type Route =
  | { name: Tab }
  | { name: 'section'; id: string }
  | { name: 'quiz'; id: string }
  | { name: 'key'; id: string }
  | { name: 'review'; id: string; queue?: string[] }
  | { name: 'student'; id: string; roll: string; student: string };

export interface Nav {
  open(route: Route): void;
  back(): void;
  /** Switch tab, optionally opening a path of screens inside it. */
  tab(tab: Tab, ...path: Route[]): void;
}

export const NavContext = createContext<Nav>(null as unknown as Nav);
export const useNav = () => useContext(NavContext);
