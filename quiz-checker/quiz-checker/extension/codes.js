// Collecting a class's students and turning them into the codes PocketUni scans.
// No page and no browser needed, so the app's tests use these too.

/** The same words as one line, without stray spaces. */
const tidy = (text) => String(text || '').replace(/\s+/g, ' ').trim();

/**
 * What a reading of the page is known by. SAP's own is "module|event", which is
 * also how PocketUni knows the class when it opens it in SAP.
 */
export const keyOf = (found) => (found.event ? `${found.code}|${found.event}` : '|');

/**
 * Adds what is on the page to what was collected before. A table that shows only
 * part of a long list is collected over several readings.
 * @param had the class as collected before, if it was
 * @param found one reading of the page
 */
export function merge(had, found) {
  const read = found.students.map((s) => [tidy(s.no), tidy(s.reg), tidy(s.name)]);
  // A table with no class named on it is the same one only if it shares students.
  if (had && keyOf(found) === '|') {
    const known = new Set(had.students.map((s) => s[0]));
    if (!read.some((s) => known.has(s[0]))) had = null;
  }
  const whole = found.expected !== null && read.length >= found.expected;
  let students = read;
  // Everything on screen at once replaces what was there, so leavers drop out.
  if (had && !whole) {
    const byNumber = new Map(had.students.map((s) => [s[0], s]));
    for (const s of read) byNumber.set(s[0], s);
    students = [...byNumber.values()];
  }
  return {
    key: keyOf(found),
    // A name the teacher typed stays.
    title: had?.renamed ? had.title : tidy(found.event),
    renamed: !!had?.renamed,
    code: tidy(found.code),
    expected: found.expected,
    students,
  };
}

/** How many of SAP's students are still to be collected. */
export const missing = (list) => Math.max(0, (list.expected ?? 0) - list.students.length);

/** FNV-1a, twice with different starts. The app checks a list with the same. */
export function hash(text) {
  return [0x811c9dc5, 0x050c5d1f]
    .map((start) => {
      let h = start;
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
      return (h >>> 0).toString(36);
    })
    .join('');
}

/** Few enough characters that a phone reads the code off a screen at once. */
const PART = 260;

/**
 * The list as the texts of one or more codes: "PUL1:id:2/7:piece". The pieces
 * joined together are the list, and the id is its hash.
 */
export function codeTexts(list, size = PART) {
  const body = JSON.stringify({
    k: list.key === '|' ? `|${list.title}` : list.key,
    t: list.title,
    c: list.code,
    e: list.expected,
    s: list.students.map((s) => s.join('\t')).join('\n'),
  })
    // Plain letters only, so that every reader gets the same text back.
    .replace(/[^\x20-\x7e]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
  const id = hash(body);
  const count = Math.ceil(body.length / size);
  const each = Math.ceil(body.length / count);
  return Array.from({ length: count }, (_, i) => `PUL1:${id}:${i + 1}/${count}:${body.slice(i * each, (i + 1) * each)}`);
}

/** The list as text that pastes into a spreadsheet, or the class page's list box. */
export const asText = (list) => list.students.map((s) => s.filter(Boolean).join('\t')).join('\n');
