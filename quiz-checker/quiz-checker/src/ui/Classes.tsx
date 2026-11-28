import { useState } from 'preact/hooks';
import { attendanceAvailable } from '../att/native';
import { db } from '../store';
import { startImport } from './att/Import';
import { ImportRow } from './att/Qr';
import { scanList } from './att/ListScan';
import { openClassForm } from './forms';
import { Icon } from './icons';
import { useNav } from './nav';
import { Avatar, Empty, NavButton, Ring, Screen, Search } from './parts';
import { plural, sectionAverage } from './queries';
import { loadSample } from './sampleActions';
import { sectionColor } from './theme';

export function Classes() {
  const nav = useNav();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const sections = db.sections.filter((s) => s.name.toLowerCase().includes(q));
  const students = q
    ? db.sections.flatMap((s) => s.roster.filter((r) => `${r.name} ${r.roll}`.toLowerCase().includes(q)).map((r) => ({ section: s, student: r }))).slice(0, 20)
    : [];

  return (
    <Screen root title="Classes" action={<NavButton icon="plus" label="New class" onClick={() => openClassForm(nav)} />}>
      {db.sections.length === 0 ? (
        <Empty icon="classes" title="No classes yet" text="Create a class, add its students, then make a quiz.">
          <button class="btn primary" onClick={() => openClassForm(nav)}>New class</button>
          <button class="btn" onClick={() => scanList(nav)}>Scan a list from your computer</button>
          {attendanceAvailable && (
            <button class="btn" onClick={() => startImport(nav)}>Get my classes from SAP</button>
          )}
          <button class="btn plain" onClick={loadSample}>Try it with sample data</button>
        </Empty>
      ) : (
        <>
          <Search value={query} placeholder="Search classes and students" onChange={setQuery} />
          <div class="cards">
            {sections.map((s) => {
              const quizzes = db.quizzes.filter((x) => x.sectionId === s.id).length;
              const average = sectionAverage(s.id);
              return (
                <button key={s.id} class="class-card" style={{ background: sectionColor(s) }} onClick={() => nav.open({ name: 'section', id: s.id })}>
                  <span class="class-text">
                    <strong>{s.name}</strong>
                    <small>
                      {plural(s.roster.length, 'student')}, {plural(quizzes, 'quiz', 'quizzes')}
                    </small>
                    {s.sample && <em>Sample</em>}
                  </span>
                  <Ring percent={average} size={66} stroke={7} tone="light">
                    <b>{average === null ? '–' : `${Math.round(average)}%`}</b>
                  </Ring>
                </button>
              );
            })}
          </div>
          {students.length > 0 && (
            <>
              <h2 class="heading">Students</h2>
              <div class="group">
                {students.map(({ section, student }) => (
                  <button key={section.id + student.roll + student.name} class="row" onClick={() => nav.open({ name: 'student', id: section.id, roll: student.roll, student: student.name })}>
                    <Avatar name={student.name} />
                    <span class="row-main">
                      <span>{student.name}</span>
                      <small>{[student.roll, section.name].filter(Boolean).join(', ')}</small>
                    </span>
                    <Icon name="next" size={16} />
                  </button>
                ))}
              </div>
            </>
          )}
          {q && !sections.length && !students.length && <p class="muted center">Nothing matches “{query}”.</p>}
          {!q && <ImportRow />}
        </>
      )}
    </Screen>
  );
}
