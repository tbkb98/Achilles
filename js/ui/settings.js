// Settings, backup and restore. Everything here stays on the phone.
import { h, kg, stepper } from '../dom.js';
import { S, settings, setSetting, setKV, exportAll, importData, eraseAll, toCSV, toSheetCSV, activeSession, today } from '../state.js';
import { TEMPLATES } from '../../seed/program.js';
import { migrateRoutines } from '../program.js';
import { go } from '../app.js';
import { bell, fanfare, unlockAudio, shareFile, BELL_TONES } from '../platform/device.js';
import { fxPreview, forgeScene } from './fx.js';
import { isNative } from '../platform/native.js';
import { stage } from './common.js';
import { render, toast, applyUpdate, VERSION } from '../app.js';

const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];

function toggle(label, key) {
  const on = !!settings()[key];
  return h('button', { class: 'btn' + (on ? ' on' : ''), role: 'switch', 'aria-checked': on ? 'true' : 'false', style: 'justify-content:space-between', onclick: async () => { await setSetting(key, !on); render(); } }, h('span', {}, label), h('span', { class: 'num', style: 'font-size:10px' }, on ? 'ON' : 'OFF'));
}
function twoTap(label, armedLabel, fn) {
  let armed = false;
  const b = h('button', { class: 'btn', onclick: () => { if (!armed) { armed = true; b.textContent = armedLabel; b.classList.add('on'); setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('on'); }, 4000); return; } fn(); } }, label);
  return b;
}
function pickFile(mode) {
  const inp = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
  inp.addEventListener('change', async () => {
    const f = inp.files && inp.files[0]; inp.remove(); if (!f) return;
    try {
      const n = await importData(JSON.parse(await f.text()), mode);
      await migrateRoutines();
      toast(mode === 'replace' ? 'Backup restored.' : n ? `Imported ${n} records.` : 'Nothing new in that file.');
    } catch (e) { toast(e instanceof SyntaxError ? 'That file is not readable.' : e.message); }
    render();
  });
  document.body.append(inp); inp.click();
}

export function settingsView() {
  const st = settings(), a = activeSession(), busy = a && a.status === 'ACTIVE';
  const own = S.sessions.filter((s) => !s.imported).length;
  return h('div', { class: 'screen tabbed' },
    h('div', { class: 'label' }, 'SETTINGS'),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'Upper body day'),
      TEMPLATES.filter((t) => t.dayType === 'UPPER').map((t) => h('button', { class: 'btn' + (st.upperTemplate === t.id ? ' on' : ''), 'aria-pressed': st.upperTemplate === t.id ? 'true' : 'false', onclick: async () => { await setSetting('upperTemplate', t.id); render(); } }, t.id === 'upper-revised' ? 'Revised: bench first, lateral raises, pullover' : 'As logged in your sheet')),
      h('div', { class: 'mute small' }, 'Applies from the next session you start.'),
      h('button', { class: 'btn', onclick: () => go('routines') }, 'Edit my routines'),
      h('button', { class: 'btn', onclick: () => go('pillars') }, 'Pillars and quotes')),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'Bar and plates'),
      h('div', { class: 'stepper sm' }, h('span', { style: 'width:70px' }, 'Bar'), stepper({ value: st.bar, step: 2.5, min: 5, max: 30, fmt: (x) => `${kg(x)} kg`, label: 'bar weight', onChange: (x) => setSetting('bar', x) })),
      h('div', { class: 'mute small' }, 'Plates your gym has, per side:'),
      h('div', { style: 'display:grid;grid-template-columns:repeat(4,1fr);gap:8px' }, PLATES.map((p) => {
        const on = st.plates.includes(p);
        return h('button', { class: 'btn' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', style: 'padding:0', onclick: async () => { await setSetting('plates', on ? st.plates.filter((x) => x !== p) : [...st.plates, p].sort((x, y) => y - x)); render(); } }, kg(p));
      }))),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'When rest ends'),
      toggle('Bell', 'bell'), toggle('Bell sounds on silent', 'loud'), toggle('Screen flash', 'flash'), toggle('Tick at 10 seconds', 'tick'),
      h('div', { class: 'mute small' }, 'Bell tone:'),
      h('div', { class: 'grid3' }, Object.keys(BELL_TONES).map((k) => h('button', { class: 'btn tight' + (st.bellTone === k ? ' on' : ''), 'aria-pressed': st.bellTone === k ? 'true' : 'false', onclick: async () => { unlockAudio(st.loud); bell(k); await setSetting('bellTone', k); render(); } }, k[0].toUpperCase() + k.slice(1)))),
      h('button', { class: 'btn', onclick: () => { unlockAudio(st.loud); bell(st.bellTone); } }, 'Test the bell'),
      h('div', { class: 'mute small' }, 'The bell and flash need Achilles open on screen. A locked phone stays quiet.')),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'Hero'),
      toggle('Offer a power or rage set after a lift made in full', 'bonus'), toggle('Scene when a workout is logged', 'scene'),
      h('div', { class: 'grid2' },
        h('button', { class: 'btn power', onclick: () => fxPreview('power', stage()) }, 'Test power set'),
        h('button', { class: 'btn rage', onclick: () => fxPreview('rage', stage()) }, 'Test rage set'),
        h('button', { class: 'btn', onclick: () => fxPreview('cracks', stage()) }, 'Test muscle cracks'),
        h('button', { class: 'btn', onclick: () => { unlockAudio(st.loud); const n = stage(); forgeScene({ from: n, to: Math.min(6, n + 1), cracks: 10, kicker: 'TEST · LOWER BODY DAY · LOGGED', title: 'REBUILT STRONGER.',
          lines: ['LEGS · HAMSTRINGS · GLUTES · QUADS · CALVES · ABS · NECK', 'Torn today. Eat, sleep, and they grow back bigger.'], sound: st.bell ? fanfare : null }); } }, 'Test end scene')),
      h('div', { class: 'mute small' }, 'He gains a crack for every lift you finish, and heals when the workout is logged.')),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'Session'),
      toggle('Ask "Safeties set?" before the squat', 'safety'), toggle('Pillars during rest', 'pillars'),
      toggle('Warm-up list before the first lift', 'warmup'), toggle('Stretch prompt between lifts', 'stretch'),
      toggle('Warm-up sets before squat and bench', 'warmsets'),
      h('div', { class: 'stepper sm' }, h('span', { style: 'width:70px' }, 'Sauna'), stepper({ value: st.sauna, step: 1, max: 60, fmt: (x) => `${x} min`, label: 'sauna minutes', onChange: (x) => setSetting('sauna', x) })),
      h('div', { class: 'stepper sm' }, h('span', { style: 'width:70px' }, 'Hammam'), stepper({ value: st.hammam, step: 1, max: 60, fmt: (x) => `${x} min`, label: 'hammam minutes', onChange: (x) => setSetting('hammam', x) }))),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'Your data'),
      h('div', { class: 'mute small' }, `${own} sessions logged here, ${S.sessions.length - own} from your sheet, ${S.weights.length} weigh-ins, ${S.days.length} days of eating. ` + (S.kv.lastBackupAt ? `Last backup ${S.kv.lastBackupAt.slice(0, 10)}.` : 'No backup yet.')),
      h('button', { class: 'btn on', onclick: async () => { if (await shareFile(`achilles-backup-${today()}.json`, JSON.stringify(exportAll()), 'application/json')) { await setKV('lastBackupAt', new Date().toISOString()); render(); } } }, 'Back up to a file'),
      h('button', { class: 'btn', onclick: () => shareFile(`achilles-sets-${today()}.csv`, toCSV(), 'text/csv') }, 'Export sets as CSV'),
      h('button', { class: 'btn', onclick: () => shareFile(`achilles-sheet-${today()}.csv`, toSheetCSV(), 'text/csv') }, 'Export in my sheet layout'),
      h('button', { class: 'btn', onclick: () => pickFile('merge') }, 'Import a setup or history file'),
      twoTap('Restore from a backup', 'Tap again: this replaces everything', () => pickFile('replace')),
      twoTap('Erase everything on this phone', 'Tap again to erase', async () => { await eraseAll(); toast('Erased.'); render(); }),
      h('div', { class: 'mute small' }, 'Nothing leaves this phone unless you export it. ' + (S.persisted === false ? 'iOS has not marked this storage as permanent, so keep a backup.' : ''))),

    h('div', { class: 'panel' }, h('div', { class: 'label gold' }, 'About'),
      h('div', { class: 'mute small' }, `Achilles ${VERSION}${isNative ? ' in the native app. Updates come with a new build from Xcode' : ''}. Everything you log stays on this phone.`),
      !isNative && S.updateReady && h('button', { class: 'btn on', disabled: busy, onclick: applyUpdate }, busy ? 'Update ready · finish your session first' : 'Update ready · install now'),
      !isNative && !S.updateReady && h('button', { class: 'btn', onclick: async () => { try { if (S.swReg) await S.swReg.update(); } catch (e) {} setTimeout(() => { toast(S.updateReady ? 'Update found.' : 'You have the latest version.'); render(); }, 1200); } }, 'Check for an update')));
}
