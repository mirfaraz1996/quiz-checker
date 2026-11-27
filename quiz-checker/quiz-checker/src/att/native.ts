// The iPhone side: a second web view that holds the university's SAP page.
// See plugins/portal-view.
import { registerPlugin } from '@capacitor/core';
import { isNative } from '../native';
import type { Bridge } from './portal';

export type Button = 'primary' | 'secondary' | 'closed';

export interface Bar {
  title: string;
  hint: string;
  primary?: string;
  secondary: string;
}

interface Plugin {
  openPage(options: { url: string; fresh?: boolean }): Promise<void>;
  run(options: { script: string }): ReturnType<Bridge['run']>;
  show(bar: Bar): Promise<{ button: Button }>;
  hide(): Promise<void>;
  signOut(): Promise<void>;
}

const PortalView = registerPlugin<Plugin>('PortalView');

/** A browser cannot hold the SAP page, so attendance only works in the app. */
export const attendanceAvailable = isNative;

export const view = {
  open: (url: string) => PortalView.openPage({ url, fresh: true }),
  run: (script: string) => PortalView.run({ script }),
  show: async (bar: Bar) => (await PortalView.show(bar)).button,
  hide: () => PortalView.hide(),
  signOut: () => PortalView.signOut(),
};
