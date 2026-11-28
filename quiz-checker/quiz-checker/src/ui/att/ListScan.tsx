/** Scanning a class list off the computer's screen, then checking and saving it. */
import { addScanned } from '../../att/session';
import { ListReader, type ScannedList } from '../../core/listcode';
import { readClosingCode, readPairCode } from '../../core/qr';
import { haptic } from '../../device';
import type { Nav } from '../nav';
import { setCover } from '../overlay';
import { unsaved } from './Import';
import { Scanner } from './Scanner';

const another = (text: string) =>
  readPairCode(text)
    ? 'That code connects a phone. This needs the codes from the PocketUni button in the computer’s browser.'
    : readClosingCode(text)
      ? 'That is a closing code. Scan it from QR attendance.'
      : 'That is not a class list. Scan the codes from the PocketUni button in the computer’s browser.';

/** @param reviewing the screen for checking lists is already open */
export function scanList(nav: Nav, reviewing = false) {
  haptic('bump');
  const reader = new ListReader();
  let found: ScannedList | undefined;
  /** Which of the list's codes have been read. */
  let got: boolean[] = [];
  const count = () => got.filter(Boolean).length;
  setCover(() => (
    <Scanner
      title="Scan a class list"
      hint="In Chrome on your computer, open the class in SAP and click the PocketUni button. Then point the camera at its code."
      wrong={(text) => {
        const read = reader.add(text);
        if (!read) return another(text);
        const before = count();
        got = read.got;
        found = read.list;
        if (found) return '';
        if (read.broken) {
          got = [];
          return 'Those codes did not make a class list. Keep the camera on the code to read them again.';
        }
        if (count() > before) haptic();
        return `Got ${count()} of ${got.length}. Keep the camera on the code until all are in.`;
      }}
      below={() =>
        got.length > 1 && (
          <div class="pieces" aria-hidden="true">
            {got.map((have, i) => (
              <i key={i} class={have ? 'in' : ''} />
            ))}
          </div>
        )
      }
      done={(text) => {
        setCover(null);
        if (!text || !found) return;
        haptic('success');
        // Lists still waiting to be saved are kept beside the new one.
        addScanned(found, unsaved());
        if (!reviewing) nav.open({ name: 'sapimport' });
      }}
    />
  ));
}
