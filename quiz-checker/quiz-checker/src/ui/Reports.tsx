import { useState } from 'preact/hooks';
import { gradebookCsv, keyComplete } from '../core/grade';
import { mean, percent, questionStats, ranking } from '../core/stats';
import { db, settings } from '../store';
import { Bar, Histogram, Trend } from './charts';
import { Icon } from './icons';
import { useNav } from './nav';
import { Avatar, Chips, Empty, Screen } from './parts';
import { exportCsv, quizAverage, quizzesOf, subsOf } from './queries';
import { niceDate } from './theme';

export function Reports() {
  const nav = useNav();
  const [picked, setPicked] = useState('');
  const section = db.sections.find((s) => s.id === picked) ?? db.sections.find((s) => quizzesOf(s.id).some((q) => quizAverage(q) !== null)) ?? db.sections[0];
  const pass = settings().passPercent;

  if (!section)
    return (
      <Screen root title="Reports">
        <Empty icon="chart" title="No reports yet" text="Reports appear once you have marked a quiz.">
          <button class="btn primary" onClick={() => nav.tab('classes')}>Go to classes</button>
        </Empty>
      </Screen>
    );

  const quizzes = quizzesOf(section.id).reverse();
  const trend = quizzes.map((q) => ({ quiz: q, label: niceDate(q.date), value: quizAverage(q) })).filter((p) => p.value !== null) as {
    quiz: (typeof quizzes)[number];
    label: string;
    value: number;
  }[];
  const all = quizzes.flatMap((q) => subsOf(q.id).map((s) => percent(q, s))).filter((p): p is number => p !== null);
  const bins = [0, 0, 0, 0, 0];
  for (const p of all) bins[Math.min(4, Math.floor(p / 20))]++;
  const ranked = ranking(db, section).filter((r) => r.average !== null);
  const top = ranked.slice(0, 3);
  const struggling = ranked.filter((r) => r.average! < pass).reverse().slice(0, 6);
  const hardest = quizzes
    .filter((q) => keyComplete(q) && subsOf(q.id).length)
    .flatMap((q) => questionStats(q, subsOf(q.id)).map((s) => ({ quiz: q, ...s })))
    .filter((s) => s.sheets > 0)
    .sort((a, b) => a.correct - b.correct)
    .slice(0, 5);
  const average = mean(all);
  const change = trend.length > 1 ? Math.round(trend[trend.length - 1].value - trend[trend.length - 2].value) : null;

  const student = (r: (typeof ranked)[number], extra?: string) => (
    <button key={r.student.roll + r.student.name} class="row" onClick={() => nav.open({ name: 'student', id: section.id, roll: r.student.roll, student: r.student.name })}>
      {extra ? <span class={`medal m${extra}`}>{extra}</span> : null}
      <Avatar name={r.student.name} size={36} />
      <span class="row-main">
        <span>{r.student.name}</span>
        <small>{r.student.roll}</small>
      </span>
      <span class={`score ${r.average! < pass ? 'low' : ''}`}>{Math.round(r.average!)}%</span>
    </button>
  );

  return (
    <Screen root title="Reports">
      <Chips options={db.sections.map((s) => ({ value: s.id, label: s.name }))} value={section.id} onChange={setPicked} />
      {!all.length ? (
        <Empty icon="chart" title="Nothing finished yet" text="Scan sheets, set the answer key and enter written marks to see this class's report." />
      ) : (
        <div key={section.id} class="report">
          <div class="panel">
            <div class="headline">
              <b>{Math.round(average!)}%</b>
              <span>
                class average
                {change !== null && (
                  <em class={`tag ${change < 0 ? 'bad' : 'good'}`}>
                    {change > 0 ? '+' : ''}
                    {change} on the last quiz
                  </em>
                )}
              </span>
            </div>
            <Trend points={trend} passPercent={pass} />
          </div>
          <div class="panel">
            <h2>How scores spread</h2>
            <Histogram bins={bins} passPercent={pass} />
          </div>
          {top.length > 0 && (
            <>
              <h2 class="heading">Top students</h2>
              <div class="group">{top.map((r, i) => student(r, String(i + 1)))}</div>
            </>
          )}
          {struggling.length > 0 && (
            <>
              <h2 class="heading">Below the pass mark</h2>
              <div class="group">{struggling.map((r) => student(r))}</div>
            </>
          )}
          {hardest.length > 0 && (
            <>
              <h2 class="heading">Hardest questions</h2>
              <div class="group">
                {hardest.map((h, i) => (
                  <button key={h.quiz.id + h.q} class="row" onClick={() => nav.open({ name: 'quiz', id: h.quiz.id })}>
                    <span class="num">{h.q + 1}</span>
                    <span class="row-main">
                      <small>{h.quiz.title}</small>
                      <Bar percent={h.correct} tone={h.correct < 40 ? 'bad' : 'fair'} delay={i * 60} />
                    </span>
                    <span class="pct">{Math.round(h.correct)}%</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <button class="btn primary" onClick={() => exportCsv(`${section.name} gradebook.csv`, gradebookCsv(db, section))}>
            <Icon name="share" size={20} />
            Export gradebook
          </button>
        </div>
      )}
    </Screen>
  );
}
