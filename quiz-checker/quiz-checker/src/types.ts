import type { QrResult, QrStudent, Marks } from './core/qr';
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
  /** The SAP class the list was imported from, as "module|event". */
  course?: string;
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

/** A closing code that has been scanned or fetched. */
export interface QrRecord extends QrResult, Marks {
  added: number;
  /** Students whose mark the teacher changed on this phone. */
  mine?: string[];
  /** The class page's student list, for showing names. */
  list?: QrStudent[];
}

export interface QrClassData {
  name?: string;
  detail?: string;
  course?: string;
  students?: QrStudent[];
  /** The list has not reached the class page yet. */
  pending?: boolean;
}

export interface QrData {
  /** The teacher's class page. The token is left out of backups. */
  server?: { url: string; token: string };
  /** What this phone knows about a class: its SAP class and the list the teacher chose. */
  classes: Record<string, QrClassData>;
  records: QrRecord[];
}

export interface Database {
  version: 1;
  sections: Section[];
  quizzes: Quiz[];
  submissions: Submission[];
  settings?: Partial<Settings>;
  timetable?: Timetable;
  qr?: QrData;
}
