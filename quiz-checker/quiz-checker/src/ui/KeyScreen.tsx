import { useState } from 'preact/hooks';
import { db, update } from '../store';
import { readKeySheet } from '../scan';
import type { Rect } from '../core/grid';
import type { Nav } from './App';
import { Busy, Capture, Crop, Screen } from './parts';

interface Scanned {
  picture: string;
  width: number;
  height: number;
  boxes: Rect[];
  check: boolean[];
}

export function KeyScreen({ id, nav }: { id: string; nav: Nav }) {
  const quiz = db.quizzes.find((q) => q.id === id);
  const [key, setKey] = useState(() => Array.from({ length: quiz?.questions ?? 0 }, (_, i) => quiz!.key[i] ?? ''));
  const [scanned, setScanned] = useState<Scanned | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  if (!quiz) return null;
  const letters = [...'ABCDE'.slice(0, quiz.options)];
  const unset = key.filter((k) => !k).length;

  const scan = async (urls: string[]) => {
    setError('');
    setBusy('Reading the key sheet');
    try {
      const result = await readKeySheet(urls, quiz);
      if (!result) {
        setError(
          `Could not find ${quiz.questions} answer boxes. Get the whole table in the picture, flat and well lit, or tap the letters below.`,
        );
        return;
      }
      setKey(result.answers.map((a) => a.letter));
      setScanned({
        picture: result.picture,
        width: result.width,
        height: result.height,
        boxes: result.answers.map((a) => a.box),
        check: result.answers.map((a) => a.check || !a.letter),
      });
      setDirty(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      urls.filter((u) => u.startsWith('blob:')).forEach(URL.revokeObjectURL);
      setBusy('');
    }
  };

  const toggle = (i: number, letter: string) => {
    setDirty(true);
    setKey((k) =>
      k.map((v, j) => {
        if (j !== i) return v;
        return v.includes(letter) ? v.replace(letter, '') : [...v, letter].sort().join('');
      }),
    );
    setScanned((s) => s && { ...s, check: s.check.map((c, j) => (j === i ? false : c)) });
  };

  const save = () => {
    update(() => (quiz.key = key));
    nav.back();
  };

  return (
    <Screen
      title="Answer key"
      onBack={() => (!dirty || confirm('Leave without saving the answer key?')) && nav.back()}
      footer={
        <button class="primary" onClick={save}>
          {unset ? `Save key (${unset} not set)` : 'Save key'}
        </button>
      }
    >
      <p>Scan a sheet with the correct answers written in, or tap them below. Tap two letters if both count.</p>
      <Capture label="Scan key sheet" onPages={scan} onError={setError} />
      {error && <p class="error" role="alert">{error}</p>}
      {scanned && <p class="summary">Compare each letter with the handwriting, then save.</p>}
      <ol class="key">
        {key.map((value, i) => (
          <li key={i} class={scanned?.check[i] ? 'unsure' : ''}>
            <span class="num">{i + 1}</span>
            {scanned && (
              <Crop src={scanned.picture} width={scanned.width} height={scanned.height} box={scanned.boxes[i]} label={`Handwriting in box ${i + 1}`} />
            )}
            <span class="choices">
              {letters.map((l) => (
                <button key={l} class={value.includes(l) ? 'on' : ''} aria-pressed={value.includes(l)} onClick={() => toggle(i, l)}>
                  {l}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ol>
      {busy && <Busy message={busy} />}
    </Screen>
  );
}
