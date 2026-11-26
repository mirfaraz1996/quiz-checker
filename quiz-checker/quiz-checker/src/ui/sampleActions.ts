import { haptic } from '../device';
import { sampleData } from '../sample';
import { db, mergeBackup, removeSection, setSetting } from '../store';
import { showToast } from './overlay';

export async function loadSample() {
  haptic('success');
  await mergeBackup({ version: 1, ...sampleData() });
  await setSetting({ onboarded: true });
  showToast('Sample classes added');
}

export async function clearSample() {
  for (const section of db.sections.filter((s) => s.sample)) await removeSection(section.id);
  showToast('Sample classes removed');
}
