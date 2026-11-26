import { useState } from 'preact/hooks';
import { haptic } from '../device';
import { db, update } from '../store';
import { Icon } from './icons';
import { useNav } from './nav';
import { confirmSheet, showToast } from './overlay';
import { Crop, NavButton, Screen } from './parts';
import { openKeyScan, type KeyScan } from './ScanFlow';

export function KeyScreen({ id }: { id: string }) {
  const nav = useNav();
  const quiz = db.quizzes.find((q) => q.id === id);
  const [key, setKey] = useState(() => Array.from({ length: quiz?.questions ?? 0 }, (_, i) => quiz!.key[i] ?? ''));
  const [scan, setScan] = useState<KeyScan | null>(null);
  const [dirty, setDirty] = useState(false);
  if (!quiz) return <Screen title="Quiz removed">{null}</Screen>;
  const letters = [...'ABCDE'.slice(0, quiz.options)];
  const set = key.filter(Boolean).length;

  const toggle = (i: number, letter: string) => {
    haptic();
    setDirty(true);
    setKey((k) => k.map((v, j) => (j !== i ? v : v.includes(letter) ? v.replace(letter, '') : [...v, letter].sort().join(''))));
    setScan((s) => s && { ...s, check: s.check.map((c, j) => (j === i ? false : c)) });
  };

  const leave = async () => {
    if (!dirty || (await confirmSheet('Leave without saving?', 'The changes to this answer key will be lost.', 'Discard changes'))) nav.back();
  };

  const save = () => {
    haptic('success');
    update(() => (quiz.key = key));
    nav.back();
    showToast(set === quiz.questions ? 'Answer key saved' : `Saved with ${quiz.questions - set} not set`);
  };

  return (
    <Screen
      title="Answer key"
      subtitle={`${quiz.title}. Tap two letters if both count.`}
      onBack={leave}
      action={
        <NavButton
          icon="trash"
          label="Clear all letters"
          onClick={() => {
            setDirty(true);
            setScan(null);
            setKey(key.map(() => ''));
          }}
        />
      }
      footer={
        <button class="btn primary" onClick={save}>
          Save key
        </button>
      }
    >
      <div class="progress">
        <div class="bar-track">
          <span style={{ width: `${(set / quiz.questions) * 100}%` }} />
        </div>
        <span>{set} of {quiz.questions}</span>
      </div>
      <button
        class="scan-card"
        onClick={() =>
          openKeyScan(quiz, (found, picture) => {
            setKey(found);
            setScan(picture);
            setDirty(true);
          })
        }
      >
        <Icon name="scan" size={28} />
        <span>
          <strong>{scan ? 'Scan again' : 'Scan a filled-in sheet'}</strong>
          <small>{scan ? 'Compare each letter with the handwriting, then save.' : 'Or tap the letters below.'}</small>
        </span>
      </button>
      <ol class="keylist">
        {key.map((value, i) => (
          <li key={i} class={scan?.check[i] ? 'unsure' : ''}>
            <span class="num">{i + 1}</span>
            {scan && <Crop src={scan.picture} width={scan.width} height={scan.height} box={scan.boxes[i]} label={`Handwriting in box ${i + 1}`} />}
            <span class="letters">
              {letters.map((l) => (
                <button key={l} class={value.includes(l) ? 'on' : ''} aria-pressed={value.includes(l)} aria-label={`Question ${i + 1}, ${l}`} onClick={() => toggle(i, l)}>
                  {l}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </Screen>
  );
}
