// A browser keeps its own settings (theme, widget layout, demo data), so after a redesign an old visit can
// make the same link look different on a teammate's laptop. When the design version changes, clear the saved
// look and the old demo log once, so everyone opens on the same default. Bump this after a visible redesign.
const UI_VERSION = '2026-12-09';
try {
  if (localStorage.getItem('qc.ui') !== UI_VERSION) {
    for (const k of Object.keys(localStorage)) {
      if (k === 'qc.dash.theme' || k === 'qc.app.theme' || k === 'qc.dash.user' || k.startsWith('qc.board.') || k === 'qc-alert.log.v1') localStorage.removeItem(k);
    }
    localStorage.setItem('qc.ui', UI_VERSION);
  }
} catch {
  /* storage blocked: nothing saved to clear */
}

// Jury links carry who this device is and which room it joins, before the hash:
//   .../Studio-3/?room=jury-4821&as=ramesh#app        a phone, signed in as Ramesh
//   .../Studio-3/?room=jury-4821&dash=priya#dashboard  the laptop, as Priya
// Saved before the store loads, then removed from the address so a refresh keeps the same page.
try {
  const q = new URLSearchParams(location.search);
  const room = q.get('room');
  if (room !== null) {
    if (room === '' || room === 'off') localStorage.removeItem('qc.room');
    else if (/^[a-z0-9-]{3,24}$/.test(room)) localStorage.setItem('qc.room', room);
  }
  const as = q.get('as');
  if (as && /^[a-z]+$/.test(as)) {
    localStorage.setItem('qc.app.user', as);
    localStorage.setItem('qc.app.ready', '1');
  }
  const dash = q.get('dash');
  if (dash && /^[a-z]+$/.test(dash)) localStorage.setItem('qc.dash.user', dash);
  if (room !== null || as || dash) history.replaceState(null, '', location.pathname + location.hash);
} catch {
  /* storage blocked: the page still works on its own */
}

export {};
