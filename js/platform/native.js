// The native iPhone app hosts this same code in a web view and listens on one message handler.
// In a browser nothing is listening and every call here does nothing.
const port = typeof window !== 'undefined' && window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.achilles;
export const isNative = !!port;
export function tell(msg) { try { if (port) port.postMessage(msg); } catch (e) { /* the shell is gone; carry on as a web app */ } }

// Messages coming back from the shell: window.achillesNative.recv({ type, ... })
const handlers = {};
export function onNative(type, fn) { handlers[type] = fn; }
if (typeof window !== 'undefined') window.achillesNative = { recv(msg) { try { const f = handlers[msg && msg.type]; if (f) f(msg); } catch (e) { /* a bad message must not break the app */ } } };

// The rest timer, mirrored to the phone itself: a lock-screen alert at the end and a live countdown (also on the watch).
let lastTimer = null;
export function timerToNative(s) {
  if (!isNative) return;
  const t = s && s.status === 'ACTIVE' && !s.bonus ? s.timer : null;
  const key = t ? `${t.kind}|${t.startedAt}|${t.endsAt}` : '';
  if (key === lastTimer) return;
  lastTimer = key;
  if (!t) return tell({ t: 'timer', on: false });
  const e = s.exercises[s.cursor] || {};
  tell({ t: 'timer', on: true, startedAt: t.startedAt, endsAt: t.endsAt, title: t.kind === 'rest' ? 'REST' : 'NEXT LIFT', line: e.name || '' });
}
// The sauna and hammam timer: an alert at the target, then it keeps counting.
export function spaToNative(t) {
  if (!isNative) return;
  if (!t) return tell({ t: 'spa', on: false });
  tell({ t: 'spa', on: true, startedAt: t.startedAt, endsAt: t.startedAt + t.target[t.phase] * 60000, title: t.phase === 0 ? 'SAUNA' : 'HAMMAM', line: `${t.target[t.phase]} min` });
}
// A full copy of the data, kept as a file by the shell in case the web view's storage is ever lost.
let mirrorT = null;
export function mirrorSoon(make) {
  if (!isNative) return;
  clearTimeout(mirrorT);
  mirrorT = setTimeout(() => { try { tell({ t: 'mirror', json: JSON.stringify(make()) }); } catch (e) {} }, 4000);
}
