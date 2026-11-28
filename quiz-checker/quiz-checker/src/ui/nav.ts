import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Who } from '../core/timetable';

export type Module = 'marking' | 'timetable' | 'attendance';
export type Tab = 'home' | 'classes' | 'quizzes' | 'reports' | 'today' | 'week' | 'find' | 'browse' | 'manage' | 'attendance';

export const moduleOf = (tab: Tab): Module =>
  tab === 'attendance' ? 'attendance'
  : tab === 'home' || tab === 'classes' || tab === 'quizzes' || tab === 'reports' ? 'marking'
  : 'timetable';

/** The screen each part of the app starts on. */
export const FIRST_TAB: Record<Module, Tab> = { marking: 'home', timetable: 'today', attendance: 'attendance' };

export type Route =
  | { name: Tab }
  /** The whole app's settings, opened over whichever screen asked. */
  | { name: 'settings' }
  | { name: 'section'; id: string }
  | { name: 'quiz'; id: string }
  | { name: 'key'; id: string }
  | { name: 'review'; id: string; queue?: string[] }
  | { name: 'student'; id: string; roll: string; student: string }
  | { name: 'who'; who: Who }
  | { name: 'meet'; whos: Who[] }
  | { name: 'clashes' }
  | { name: 'class'; date: string; result?: string }
  | { name: 'qr'; from?: string }
  | { name: 'qrresult'; id: string }
  | { name: 'qrclasses' }
  /** The classes just read from SAP, to be checked and saved. */
  | { name: 'sapimport' };

export interface Nav {
  open(route: Route): void;
  back(): void;
  /** Switch tab, optionally opening a path of screens inside it. */
  tab(tab: Tab, ...path: Route[]): void;
  /** Move between the parts of the app, returning to where you were. */
  module(module: Module): void;
}

export const NavContext = createContext<Nav>(null as unknown as Nav);
export const useNav = () => useContext(NavContext);
