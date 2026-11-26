import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Who } from '../core/timetable';

export type Module = 'marking' | 'timetable';
export type Tab = 'home' | 'classes' | 'reports' | 'settings' | 'today' | 'week' | 'find' | 'browse' | 'manage';

export const moduleOf = (tab: Tab): Module =>
  tab === 'home' || tab === 'classes' || tab === 'reports' || tab === 'settings' ? 'marking' : 'timetable';

export type Route =
  | { name: Tab }
  | { name: 'section'; id: string }
  | { name: 'quiz'; id: string }
  | { name: 'key'; id: string }
  | { name: 'review'; id: string; queue?: string[] }
  | { name: 'student'; id: string; roll: string; student: string }
  | { name: 'who'; who: Who }
  | { name: 'meet'; whos: Who[] }
  | { name: 'clashes' };

export interface Nav {
  open(route: Route): void;
  back(): void;
  /** Switch tab, optionally opening a path of screens inside it. */
  tab(tab: Tab, ...path: Route[]): void;
  /** Move between marking and the timetable, returning to where you were. */
  module(module: Module): void;
}

export const NavContext = createContext<Nav>(null as unknown as Nav);
export const useNav = () => useContext(NavContext);
