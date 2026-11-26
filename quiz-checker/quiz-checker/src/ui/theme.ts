import type { Section } from '../types';

export const COLORS: Record<string, string> = {
  indigo: '#4b5bf0',
  teal: '#0f9d8a',
  coral: '#ef5b5b',
  amber: '#d98b06',
  violet: '#8b5cf6',
  sky: '#1493d1',
};

export const ACCENTS = ['indigo', 'teal', 'violet', 'sky', 'coral'];

export const sectionColor = (s: Section | undefined) => COLORS[s?.color ?? 'indigo'] ?? COLORS.indigo;

export const niceDate = (iso: string) => {
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

export const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
