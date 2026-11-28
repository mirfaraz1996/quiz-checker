/** Connecting this phone to the class page: by scanning its code, or by typing. */
import { useEffect, useState } from 'preact/hooks';
import { readPairCode } from '../../core/qr';
import { haptic } from '../../device';
import { ApiError, askPair, claimPair, link, pageAddress } from '../../qr/api';
import { sendPending, setServer } from '../../qr/actions';
import { db } from '../../store';
import { Icon } from '../icons';
import { openSheet, setCover, showToast } from '../overlay';
import { Field } from '../parts';
import { plural } from '../queries';
import { Scanner } from './Scanner';

const hostOf = (url: string) => url.replace(/^https?:\/\//, '');

/** Signs in with a new token, then sends any student lists that were waiting for it. */
async function connected(url: string, token: string) {
  await setServer({ url, token });
  haptic('success');
  try {
    const sent = await sendPending();
    showToast(sent ? `Connected. ${plural(sent, 'student list')} sent.` : 'Connected');
  } catch (e) {
    showToast(`Connected, but the student lists were not sent. ${(e as Error).message}`);
  }
}

export function scanToConnect() {
  haptic('bump');
  setCover(() => (
    <Scanner
      title="Scan the computer’s code"
      hint="On your computer, open the class page and choose Connect phone."
      wrong={(text) => (readPairCode(text) ? '' : 'That is not the code for connecting a phone. Choose Connect phone on the class page.')}
      done={(text) => {
        setCover(null);
        const found = text ? readPairCode(text) : null;
        if (found) confirm(found.url, found.code);
      }}
    />
  ));
}

function couldNot(message: string) {
  haptic('warning');
  openSheet('Could not connect', (close) => (
    <>
      <p class="muted">{message}</p>
      <button class="btn primary" onClick={() => (close(), setTimeout(scanToConnect, 60))}>
        Scan again
      </button>
    </>
  ));
}

/** Student lists will go to this address, so the teacher sees it first. */
function confirm(text: string, code: string) {
  const url = pageAddress(text);
  if (!url) return couldNot('That code does not lead to a class page.');
  haptic('success');
  openSheet('Connect to this class page?', (close) => {
    const other = db.qr?.server && db.qr.server.url !== url ? hostOf(db.qr.server.url) : '';
    return (
      <>
        <p class="address">{hostOf(url)}</p>
        <p class="muted">
          Student lists you save on this phone are sent there.
          {other && ` This replaces ${other}.`}
        </p>
        <button
          class="btn primary"
          onClick={async () => {
            haptic();
            close();
            try {
              const { claim, number } = await claimPair(url, code);
              setCover(() => <Waiting url={url} code={code} claim={claim} number={number} />);
            } catch (e) {
              couldNot((e as Error).message);
            }
          }}
        >
          Connect
        </button>
      </>
    );
  });
}

/** Shows the number to compare while the teacher answers on the computer. */
function Waiting({ url, code, claim, number }: { url: string; code: string; claim: string; number: string }) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let timer = 0;
    let over = false;
    const ask = async () => {
      try {
        const { token } = await askPair(url, code, claim);
        if (over) return;
        setOffline(false);
        if (token) {
          setCover(null);
          return void connected(url, token);
        }
      } catch (e) {
        if (over) return;
        if ((e as ApiError).reason !== 'offline') {
          setCover(null);
          return couldNot((e as Error).message);
        }
        setOffline(true);
      }
      timer = window.setTimeout(ask, 1500);
    };
    timer = window.setTimeout(ask, 800);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [claim]);
  return (
    <div class="layer scanning pairing" role="dialog" aria-label="Allow this phone">
      <p>Your computer should show</p>
      <strong>{number}</strong>
      <h2>Press Allow there</h2>
      <p role="status">{offline ? 'No connection. Trying again.' : 'Waiting for the computer'}</p>
      <i class="spinner" />
      <button class="btn plain" onClick={() => (haptic(), setCover(null))}>
        Cancel
      </button>
    </div>
  );
}

export function Connect() {
  const [typing, setTyping] = useState(false);
  const [address, setAddress] = useState('');
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const submit = async () => {
    const url = pageAddress(address);
    if (!url) return setProblem('Paste the address of your class page, such as https://qr-attendance.yourname.workers.dev');
    setBusy(true);
    setProblem('');
    try {
      await connected(url, await link(url, passcode));
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
      <p class="hint">
        Connect to send your timetable and student lists from here. Scanning closing codes works without it.
      </p>
      <button class="btn primary" onClick={scanToConnect}>
        <Icon name="scan" size={20} />
        Scan the computer’s code
      </button>
      <p class="hint center">On your computer, open the class page and choose Connect phone.</p>
      {!typing ? (
        <button class="btn plain" onClick={() => (haptic(), setTyping(true))}>
          Type the address and passcode instead
        </button>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Class page address">
            <input
              type="url"
              value={address}
              placeholder="https://"
              autocapitalize="off"
              autocorrect="off"
              spellcheck={false}
              onInput={(e) => setAddress(e.currentTarget.value)}
            />
          </Field>
          <Field label="Teacher passcode">
            <input type="password" value={passcode} autocomplete="off" onInput={(e) => setPasscode(e.currentTarget.value)} />
          </Field>
          {problem && (
            <p class="error" role="alert">
              {problem}
            </p>
          )}
          <button class="btn primary" type="submit" disabled={busy || !address.trim() || !passcode}>
            {busy ? 'Connecting' : 'Connect'}
          </button>
        </form>
      )}
    </>
  );
}
