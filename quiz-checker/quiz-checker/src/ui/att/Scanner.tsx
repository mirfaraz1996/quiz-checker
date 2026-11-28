/** The camera, looking for one QR code. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { loadReader, openCamera, readPhoto, readPicture } from '../../qr/scan';

/** The sizes the picture is shrunk to, in turn. */
const LOOKS = [760, 600, 760, 1080];

export function Scanner(props: {
  title: string;
  hint: string;
  /** What to say about a code that is not the one wanted. Empty accepts it. */
  wrong: (text: string) => string;
  done: (text: string | null) => void;
  /** Shown under the picture, and drawn again whenever the hint changes. */
  below?: () => ComponentChildren;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting');
  const [hint, setHint] = useState('');
  const finished = useRef(false);
  const finish = (text: string | null) => {
    if (finished.current) return;
    finished.current = true;
    props.done(text);
  };
  const accept = (text: string) => {
    const problem = props.wrong(text);
    if (problem) setHint(problem);
    else finish(text);
  };

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let run = 0;
    const stop = () => {
      run++;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const start = async () => {
      stop();
      const mine = run;
      try {
        const [read, opened] = await Promise.all([loadReader(), openCamera()]);
        if (mine !== run) return opened.getTracks().forEach((t) => t.stop());
        stream = opened;
        const view = video.current!;
        view.muted = true;
        view.srcObject = opened;
        await view.play();
        if (mine !== run) return;
        setCamera('on');
        const canvas = document.createElement('canvas');
        let turn = 0;
        const look = () => {
          if (mine !== run || finished.current) return;
          // A code missed at one size is often read at another; the sharpest takes longest.
          const found = readPicture(read, canvas, view, view.videoWidth, view.videoHeight, LOOKS[turn++ % LOOKS.length], true);
          if (found) accept(found);
          timer = window.setTimeout(look, 120);
        };
        look();
      } catch {
        if (mine === run) setCamera('off');
      }
    };
    // iOS stops the camera when the app is put away.
    const shown = () => (document.visibilityState === 'visible' ? start() : stop());
    document.addEventListener('visibilitychange', shown);
    start();
    return () => {
      document.removeEventListener('visibilitychange', shown);
      stop();
    };
  }, []);

  const photo = async (file: File) => {
    setHint('Reading the photo');
    const found = await readPhoto(file);
    if (found) accept(found);
    else setHint('No code was found in that photo. Fill the picture with the code and try again.');
  };

  return (
    <div class="layer camera" role="dialog" aria-label={props.title}>
      <h2>{props.title}</h2>
      <div class={`viewfinder ${camera}`}>
        <video ref={video} playsInline muted autoPlay />
        {camera !== 'on' && (
          <p>
            {camera === 'starting'
              ? 'Starting the camera'
              : 'The camera did not start. Allow it in Settings, or take a photo instead.'}
          </p>
        )}
      </div>
      {props.below?.()}
      <p class="camera-hint" role="status">
        {hint || props.hint}
      </p>
      <label class="btn">
        Take a photo instead
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            const input = e.currentTarget;
            if (input.files?.[0]) photo(input.files[0]);
            input.value = '';
          }}
        />
      </label>
      <button class="btn plain" onClick={() => finish(null)}>
        Cancel
      </button>
    </div>
  );
}
