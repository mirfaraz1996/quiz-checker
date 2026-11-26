/**
 * Made-up classes for trying the app. Sheet pictures are drawn on the fly from
 * the page id, so sample data takes almost no storage.
 */
import type { Database, Quiz, Section, Submission } from './types';

export const SHEET = { width: 1000, height: 1414 };
const CELL = { x: 92, w: 102, rows: [262, 352], head: 36, h: 54 };

export const sampleBox = (q: number) => ({
  x: CELL.x + (q % 8) * CELL.w + 2,
  y: CELL.rows[(q / 8) | 0] + CELL.head + 2,
  w: CELL.w - 4,
  h: CELL.h - 4,
});
export const sampleHeader = { x: 80, y: 150, w: 840, h: 66 };

/** Small repeatable random generator. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pen strokes for each letter in a 0..1 box.
const STROKES: Record<string, string> = {
  A: 'M.08 1 L.5 0 L.92 1 M.24 .65 L.76 .65',
  B: 'M.18 0 L.18 1 M.18 0 C.95 0 .95 .48 .18 .48 C1.05 .48 1.05 1 .18 1',
  C: 'M.9 .14 C.5 -.15 .06 .1 .08 .52 C.1 .96 .55 1.14 .92 .85',
  D: 'M.18 0 L.18 1 M.18 0 C1.12 .02 1.12 .98 .18 1',
  E: 'M.85 0 L.18 0 L.18 1 L.87 1 M.18 .49 L.7 .49',
};

export function samplePage(id: string): string {
  const [, seed, name, roll, letters, page] = id.split(':');
  const rand = random(Number(seed));
  const c = document.createElement('canvas');
  c.width = SHEET.width;
  c.height = SHEET.height;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fbfbf9';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1b1b1b';
  g.font = 'bold 30px sans-serif';
  g.fillText(page === 'back' ? 'Part B' : 'Sample Quiz', 92, 112);
  const rule = (x: number, y: number, w: number, h: number) => g.strokeRect(x + 0.5, y + 0.5, w, h);
  g.strokeStyle = '#8b8f96';
  g.lineWidth = 1.5;
  if (page === 'back') {
    g.font = '20px sans-serif';
    for (let i = 0; i < 4; i++) {
      g.fillText(`B${i + 1}  Show your working below.`, 92, 190 + i * 290);
      rule(92, 210 + i * 290, 816, 220);
      g.save();
      g.strokeStyle = '#26418f';
      g.lineWidth = 2.5;
      for (let l = 0; l < 4; l++) {
        g.beginPath();
        let x = 120;
        const y = 260 + i * 290 + l * 38;
        g.moveTo(x, y);
        while (x < 360 + rand() * 440) {
          x += 9;
          g.quadraticCurveTo(x - 5, y - 14 * rand(), x, y + 3 * rand());
        }
        g.stroke();
      }
      g.restore();
    }
    return c.toDataURL('image/jpeg', 0.7);
  }
  g.font = '21px sans-serif';
  g.fillText('Name:', 92, 196);
  g.fillText('Roll No:', 560, 196);
  g.fillRect(160, 201, 370, 1.5);
  g.fillRect(650, 201, 190, 1.5);
  g.fillStyle = '#26418f';
  g.font = 'italic 30px "Bradley Hand", "Segoe Script", "Comic Sans MS", cursive';
  g.fillText(decodeURIComponent(name), 180, 196);
  g.fillText(decodeURIComponent(roll), 664, 196);
  for (let r = 0; r < 2; r++) {
    const y = CELL.rows[r];
    g.fillStyle = '#e7e8ea';
    g.fillRect(CELL.x, y, CELL.w * 8, CELL.head);
    g.fillStyle = '#1b1b1b';
    g.font = 'bold 18px sans-serif';
    g.textAlign = 'center';
    for (let i = 0; i < 8; i++) {
      rule(CELL.x + i * CELL.w, y, CELL.w, CELL.head);
      rule(CELL.x + i * CELL.w, y + CELL.head, CELL.w, CELL.h);
      g.fillText(r * 8 + i < 15 ? String(r * 8 + i + 1) : 'Score', CELL.x + (i + 0.5) * CELL.w, y + 24);
    }
    g.textAlign = 'left';
  }
  g.strokeStyle = '#223a86';
  g.lineCap = g.lineJoin = 'round';
  [...letters].forEach((letter, q) => {
    const path = STROKES[letter];
    if (!path) return;
    const box = sampleBox(q);
    const h = box.h * (0.62 + rand() * 0.18), w = h * (0.65 + rand() * 0.2);
    g.save();
    g.translate(box.x + box.w / 2 + (rand() - 0.5) * 30, box.y + box.h / 2 + (rand() - 0.5) * 6);
    g.rotate((rand() - 0.5) * 0.25);
    g.scale(w, h);
    g.translate(-0.5, -0.5);
    const p = new Path2D(path);
    g.lineWidth = (3 + rand() * 1.6) / h;
    g.stroke(p);
    g.restore();
  });
  g.fillStyle = '#333';
  g.font = '19px sans-serif';
  for (let i = 0; i < 15; i++) {
    const x = i < 8 ? 92 : 520, y = 500 + (i % 8) * 106;
    g.fillText(`${i + 1}. Practice question number ${i + 1}`, x, y);
    g.fillText('A. first      B. second', x + 24, y + 28);
    g.fillText('C. third     D. fourth', x + 24, y + 54);
  }
  return c.toDataURL('image/jpeg', 0.72);
}

const NAMES = [
  'Ayesha Khan', 'Bilal Ahmed', 'Danish Raza', 'Eman Fatima', 'Fahad Malik', 'Hamza Ali', 'Hira Shah', 'Iqra Noor',
  'Junaid Iqbal', 'Kiran Baig', 'Maryam Zafar', 'Moiz Siddiqui', 'Nimra Aslam', 'Omar Farooq', 'Rabia Anwar',
  'Saad Qureshi', 'Sana Javed', 'Taha Hussain', 'Usman Tariq', 'Zainab Rauf',
];

const day = (ago: number) => {
  const d = new Date(Date.now() - ago * 86400000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function sampleData(): Pick<Database, 'sections' | 'quizzes' | 'submissions'> {
  const rand = random(42);
  const sections: Section[] = [];
  const quizzes: Quiz[] = [];
  const submissions: Submission[] = [];
  const classes = [
    { id: 'sample-c', name: 'Software Eng. C', color: 'indigo', count: 18, titles: ['Quiz 1: Process models', 'Quiz 2: Requirements', 'Quiz 3: Testing'] },
    { id: 'sample-a', name: 'Software Eng. A', color: 'teal', count: 12, titles: ['Quiz 1: Process models', 'Quiz 2: Requirements'] },
  ];
  classes.forEach((cls, ci) => {
    const roster = NAMES.slice(ci * 6, ci * 6 + cls.count).concat(NAMES.slice(0, Math.max(0, ci * 6 + cls.count - NAMES.length)))
      .map((name, i) => ({ name, roll: `22F-${3100 + ci * 100 + i + 1}` }));
    sections.push({ id: cls.id, name: cls.name, color: cls.color, roster, sample: true });
    const ability = roster.map(() => 0.38 + rand() * 0.58);
    cls.titles.forEach((title, qi) => {
      const quiz: Quiz = {
        id: `${cls.id}-q${qi}`, sectionId: cls.id, title, date: day((cls.titles.length - qi) * 9 - 8 + ci),
        questions: 15, options: 4, marksPerQuestion: 1, partBMax: 15,
        key: Array.from({ length: 15 }, () => 'ABCD'[(rand() * 4) | 0]),
      };
      quizzes.push(quiz);
      const difficulty = quiz.key.map(() => rand() * 0.45 - 0.2);
      const latest = qi === cls.titles.length - 1;
      roster.forEach((student, si) => {
        if (latest && si === roster.length - 1) return; // one absentee
        const letters = quiz.key.map((k, q) => {
          if (rand() < 0.03) return '';
          if (rand() < ability[si] - difficulty[q]) return k;
          return 'ABCD'.replace(k, '')[(rand() * 3) | 0];
        });
        const unsure = latest && ci === 0 && si % 5 === 1;
        const partB = latest && si % 4 === 3 ? null : Math.round(Math.min(15, Math.max(2, ability[si] * 15 + (rand() - 0.5) * 5)) * 2) / 2;
        const seed = ci * 1000 + qi * 100 + si + 1;
        const base = `sample:${seed}:${encodeURIComponent(student.name)}:${student.roll}:${letters.map((l) => l || '_').join('')}`;
        submissions.push({
          id: `${quiz.id}-${si}`, quizId: quiz.id, name: student.name, roll: student.roll,
          answers: letters.map((letter, q) => ({ letter, check: unsure && (q === 3 || q === 9), box: sampleBox(q) })),
          partB, header: sampleHeader,
          pages: [{ id: `${base}:front`, ...SHEET }, { id: `${base}:back`, ...SHEET }],
          reviewed: !unsure, gridMissing: false, createdAt: Date.parse(quiz.date) + si,
        });
      });
    });
  });
  return { sections, quizzes, submissions };
}
