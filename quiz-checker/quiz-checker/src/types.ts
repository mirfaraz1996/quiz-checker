import type { Rect } from './core/grid';
import type { Timetable } from './core/timetable';

export interface Student {
  roll: string;
  name: string;
}

export interface Section {
  id: string;
  name: string;
  roster: Student[];
  color?: string;
  /** Made-up data for trying the app out. */
  sample?: boolean;
}

export interface Quiz {
  id: string;
  sectionId: string;
  title: string;
  date: string;
  questions: number;
  /** 4 for A to D, 5 for A to E. */
  options: number;
  marksPerQuestion: number;
  /** Marks for the written part, entered by hand. 0 = there is none. */
  partBMax: number;
  /** Accepted letters per question, e.g. "C" or "BD". "" = not set. */
  key: string[];
}

export interface Answer {
  letter: string;
  check: boolean;
  box?: Rect;
}

export interface PageImage {
  id: string;
  width: number;
  height: number;
}

export interface Submission {
  id: string;
  quizId: string;
  name: string;
  roll: string;
  answers: Answer[];
  partB: number | null;
  /** First page is the one with the answer grid. */
  pages: PageImage[];
  /** Where the name line is on the first page. */
  header?: Rect;
  /** The teacher has looked at it and pressed Done. */
  reviewed: boolean;
  gridMissing: boolean;
  createdAt: number;
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  accent: string;
  haptics: boolean;
  /** A score at or above this percentage is a pass. */
  passPercent: number;
  onboarded: boolean;
  questions: number;
  options: number;
  marksPerQuestion: number;
  partBMax: number;
  /** Which part of the app was last open. */
  module: 'marking' | 'timetable' | 'attendance';
  /** The address of the university's attendance page, as pasted by the teacher. */
  portalUrl: string;
  /** Show SAP's page for a last look before Save is pressed there. */
  checkOnSap: boolean;
}

export interface Database {
  version: 1;
  sections: Section[];
  quizzes: Quiz[];
  submissions: Submission[];
  settings?: Partial<Settings>;
  timetable?: Timetable;
}
