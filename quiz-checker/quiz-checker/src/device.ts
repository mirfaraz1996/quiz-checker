/** Haptic taps and status bar colour. */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { settings } from './store';

const native = Capacitor.isNativePlatform();

export function haptic(kind: 'tap' | 'bump' | 'success' | 'warning' = 'tap') {
  if (!native || !settings().haptics) return;
  const run =
    kind === 'success' ? Haptics.notification({ type: NotificationType.Success })
    : kind === 'warning' ? Haptics.notification({ type: NotificationType.Warning })
    : Haptics.impact({ style: kind === 'bump' ? ImpactStyle.Medium : ImpactStyle.Light });
  run.catch(() => {});
}

export function statusBar(dark: boolean) {
  // "Dark" means light text for use on a dark background.
  if (native) SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
}
