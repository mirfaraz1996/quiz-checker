import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Rect } from '../core/grid';
import { pageUrl } from '../store';
import { isNative, scanWithCamera } from '../native';

export function Screen(props: {
  title: string;
  onBack?: () => void;
  action?: ComponentChildren;
  footer?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <div class="screen">
      <header class="bar">
        <div class="bar-side">
          {props.onBack && (
            <button class="link back" onClick={props.onBack}>
              <svg viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2 10l8 8" /></svg>
              Back
            </button>
          )}
        </div>
        <div class="bar-side end">{props.action}</div>
      </header>
      <main>
        <h1>{props.title}</h1>
        {props.children}
      </main>
      {props.footer && <footer class="dock">{props.footer}</footer>}
    </div>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  return (
    <div class="scrim" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={props.title}>
        <div class="modal-head">
          <h2>{props.title}</h2>
          <button class="link" onClick={props.onClose}>Cancel</button>
        </div>
        {props.children}
      </div>
    </div>
  );
}

export function Field(props: { label: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      {props.children}
    </label>
  );
}

export function usePage(id: string | undefined) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    if (id) pageUrl(id).then((u) => live && setUrl(u));
    else setUrl(null);
    return () => void (live = false);
  }, [id]);
  return url;
}

/** Shows one rectangle cut out of a page image. */
export function Crop(props: { src: string; width: number; height: number; box: Rect; label: string }) {
  const { x, y, w, h } = props.box;
  return (
    <svg class="crop" viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={props.label}>
      <image href={props.src} width={props.width} height={props.height} />
    </svg>
  );
}

/** Buttons that get sheet pictures from the document camera or the photo library. */
export function Capture(props: { label: string; onPages: (urls: string[]) => void; onError: (m: string) => void }) {
  const files = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const urls = [...(input.files ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((f) => URL.createObjectURL(f));
    input.value = '';
    if (urls.length) props.onPages(urls);
  };
  const camera = async () => {
    try {
      const urls = await scanWithCamera();
      if (urls.length) props.onPages(urls);
    } catch (e) {
      props.onError((e as Error).message);
    }
  };
  return (
    <div class="capture">
      {isNative && (
        <button class="primary" onClick={camera}>{props.label}</button>
      )}
      <label class={isNative ? 'button' : 'button primary'}>
        {isNative ? 'From photos' : `${props.label} (choose pictures)`}
        <input type="file" accept="image/*" multiple onChange={files} />
      </label>
    </div>
  );
}

export function Busy({ message }: { message: string }) {
  return (
    <div class="scrim busy" role="status">
      <div class="spinner" />
      <p>{message}</p>
    </div>
  );
}
