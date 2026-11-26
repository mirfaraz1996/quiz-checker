// A made-up timetable for trying the screens before importing a real one.
import { DEFAULT_PERIODS, type Lesson, type Timetable } from '../core/timetable';

const classes = [
  'F-25 BS Computing - Section A (3rd Semester)',
  'F-25 BS Computing - Section B (3rd Semester)',
  'F-24 BS Computing - Section A (5th Semester)',
  'F-24 BS Design (5th Semester)',
];
const teachers = ['Dr. Sana Qureshi', 'Mr. Bilal Sample', 'Ms. Hira Example', 'Dr. Omar Demo', 'Ms. Amna Practice'];
const subjects = [
  'CS201 Data Structures (3+0)',
  'CS305 Databases (3+0)',
  'CS210 Software Design (3+0)',
  'Databases (Lab)',
  'DS101 Design Studio (2+1)',
];
const rooms = ['Room 101', 'Room 102', 'Room 201', 'Computer Lab I', 'Studio'];
const starts = [0, 1, 3, 4, 6, 7].map((i) => DEFAULT_PERIODS[i]);

export function sampleTimetable(): Timetable {
  const lessons: Lesson[] = [];
  for (let day = 0; day < 5; day++)
    starts.forEach((period, slot) => {
      // Teacher, class and room all rotate together, so nothing is double-booked.
      for (let k = 0; k < 4; k++) {
        if ((day * 7 + slot * 3 + k * 5) % 4 === 0 || (day + slot + k) % 3 === 0) continue;
        const t = (day + slot + k) % teachers.length;
        lessons.push({
          id: `sample-${day}-${slot}-${k}`,
          teacher: teachers[t],
          day,
          start: period.start,
          end: period.end,
          subject: subjects[t],
          room: rooms[(slot + k) % rooms.length],
          groups: [classes[k]],
        });
      }
    });
  return {
    title: 'Sample College',
    sources: [{ name: 'Sample timetable', added: Date.now(), teachers: teachers.length, lessons: lessons.length }],
    periods: DEFAULT_PERIODS,
    teachers,
    lessons,
    me: { kind: 'teacher', name: teachers[0] },
    remind: { on: false, lead: 10 },
  };
}
