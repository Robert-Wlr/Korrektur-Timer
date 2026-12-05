/* Korrektur-Timer · Wil – EvBS
   Läuft komplett im Browser, Daten bleiben lokal (localStorage). */
import { html, render, Component } from './vendor/preact-htm.js';
import qrcode from './vendor/qrcode.js';

const MOTIV = [
  'Stark! Wieder ein Stapel vom Tisch.',
  'Der Berg schrumpft sichtbar. Gut gemacht.',
  'Ein Stapel weniger. Lös die Augen kurz vom Papier.',
  'Läuft! Gönn dir die Pause, bevor der nächste Stapel wartet.',
  'Rotstift ablegen, aufstehen, kurz ans Fenster.',
  'Sauber durchgezogen. Jetzt erst mal durchatmen.'
];
const TICKS = [
  { id: 'clock', label: 'Klassisches Uhrticken', loop: false },
  { id: 'click', label: 'Klicken', loop: false },
  { id: 'fire', label: 'Lagerfeuer-Knacken', loop: true },
  { id: 'brown', label: 'Braunes Rauschen', loop: true }
];
const ENDS = [
  { id: 'bell', label: 'Rezeptionsklingel' },
  { id: 'bowl', label: 'Klangschalen-Gong' },
  { id: 'beep', label: 'Kurzer Beep' },
  { id: 'horn', label: 'Clowns-Tröte' }
];
function pad(n){ return (n < 10 ? '0' : '') + n; }
function mmss(s){ const m = Math.floor(s / 60); return pad(m) + ':' + pad(s % 60); }
function hm(min){ const h = Math.floor(min / 60), m = min % 60; return h > 0 ? h + ' h ' + pad(m) + ' min' : m + ' min'; }
function plural(n){ return n === 1 ? '1 Arbeit' : n + ' Arbeiten'; }
function stapel(n){ return n === 1 ? '1 Stapel' : n + ' Stapel'; }
function isLoop(id){ const t = TICKS.find((x) => x.id === id); return !!(t && t.loop); }


const STORE = 'korrektur-timer-v1';
const MIN_MEASURED = 2;      // ab so vielen gemessenen Arbeiten gibt es eine Tempo-Prognose
const TIP_MEASURED = 3;      // ab so vielen gibt es ggf. einen Vorschlag
const TIP_DEVIATION = 0.2;   // ab 20 % Abweichung
const MIN_SECONDS = 30;      // kürzere Zeiten (versehentliche Klicks) werden nicht gezählt
function fitTimes(times, arr){ return arr.map((d, i) => (d && typeof times[i] === 'number') ? times[i] : null); }

/* ---------- Übertragen zwischen Geräten ----------
   Der komplette Korrekturstand wird (komprimiert) in den #-Teil eines Links gepackt.
   Der #-Teil wird nie an einen Server geschickt – die Daten wandern nur im Link. */
function b64enc(bytes){
  let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64dec(str){
  str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '=';
  const bin = atob(str), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function packState(obj){
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  if (window.CompressionStream){
    try {
      const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return 'z' + b64enc(new Uint8Array(await new Response(st).arrayBuffer()));
    } catch (e) {}
  }
  return 'j' + b64enc(bytes);
}
async function unpackState(code){
  const kind = code.charAt(0), bytes = b64dec(code.slice(1));
  let raw;
  if (kind === 'z'){
    if (!window.DecompressionStream) throw new Error('Dieser Browser kann den Link nicht entpacken.');
    const st = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    raw = new Uint8Array(await new Response(st).arrayBuffer());
  } else if (kind === 'j') raw = bytes;
  else throw new Error('Unbekanntes Format');
  return JSON.parse(new TextDecoder().decode(raw));
}
/* Stand → kompaktes Objekt */
function toPayload(st, acc){
  return { v: 1, at: Date.now(), t: st.title, n: st.total, p: st.perSet, m: st.minutes,
    d: st.doneArr.map((x) => (x ? '1' : '0')).join(''),
    s: fitTimes(st.times, st.doneArr).map((x) => (typeof x === 'number' ? x : 0)),
    a: Math.round(acc * 10) / 10, x: st.tipDismissed || 0 };
}
/* kompaktes Objekt → Stand (mit Prüfung) */
function fromPayload(o){
  const int = (v) => typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  if (!o || o.v !== 1) throw new Error('Unbekannte Version');
  if (!int(o.n) || o.n < 1 || o.n > 300 || !int(o.p) || o.p < 1 || !int(o.m) || o.m < 1 || o.m > 240) throw new Error('Ungültige Zahlen');
  if (typeof o.d !== 'string' || o.d.length !== o.n || /[^01]/.test(o.d)) throw new Error('Häkchen unvollständig');
  const doneArr = o.d.split('').map((c) => c === '1');
  const sArr = Array.isArray(o.s) ? o.s : [];
  const times = doneArr.map((d, i) => (d && int(sArr[i]) && sArr[i] > 0 ? sArr[i] : null));
  return { title: String(o.t || 'Korrektur').slice(0, 120), total: o.n, perSet: Math.min(o.p, o.n), minutes: o.m,
    doneArr, times, acc: typeof o.a === 'number' && o.a >= 0 ? o.a : 0, tipDismissed: int(o.x) ? o.x : 0, at: int(o.at) ? o.at : 0 };
}
function summary(st){
  const done = st.doneArr.filter(Boolean).length;
  const meas = fitTimes(st.times, st.doneArr).filter((x) => typeof x === 'number');
  const avg = meas.length ? meas.reduce((a, b) => a + b, 0) / meas.length : 0;
  return { done, total: st.total, open: st.total - done, nMeas: meas.length, avg, title: st.title, perSet: st.perSet, minutes: st.minutes };
}
function fmtClock(sec){ const m = Math.floor(sec / 60), r = Math.round(sec % 60); return r === 60 ? (m + 1) + ':00' : m + ':' + pad(r); }
function fmtWhen(ts){
  if (!ts) return 'unbekannt';
  const d = new Date(ts), now = new Date();
  const time = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' Uhr';
  if (d.toDateString() === now.toDateString()) return 'heute, ' + time;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'gestern, ' + time;
  return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '., ' + time;
}
function QR({ text }){
  let q;
  try { q = qrcode(0, 'M'); q.addData(text); q.make(); }
  catch (e) { try { q = qrcode(0, 'L'); q.addData(text); q.make(); } catch (e2) { return html`<p class="meta">Der Stand ist zu groß für einen QR-Code – bitte den Link verwenden.</p>`; } }
  const n = q.getModuleCount(), pad4 = 4, size = n + pad4 * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + pad4) + ' ' + (r + pad4) + 'h1v1h-1z';
  return html`<svg class="qr" viewBox=${'0 0 ' + size + ' ' + size} role="img" aria-label="QR-Code mit dem Übertragungs-Link" shape-rendering="crispEdges"><rect width=${size} height=${size} fill="#fff"/><path d=${d} fill="#1d1412"/></svg>`;
}
const DEFAULTS = { title: 'Englisch 11a · Klausur', total: 25, perSet: 5, minutes: 15 };

function loadSaved(){
  try { const raw = localStorage.getItem(STORE); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}

/* ---------- Icons ---------- */
const I = {
  plus: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  moon: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`,
  sun: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  note: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>`,
  info: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/></svg>`,
  check: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
  spk: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg>`,
  play: html`<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>`,
  edit: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>`,
  xfer: html`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5"/></svg>`,
  share: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M5 12v7.5h14V12"/></svg>`,
  copy: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/></svg>`,
  mail: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/></svg>`,
  x: html`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`
};

class App extends Component {
  constructor(props){
    super(props);
    const sv = loadSaved();
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const base = sv && sv.total ? sv : null;
    this.state = {
      screen: base ? 'run' : 'setup',
      title: base ? base.title : DEFAULTS.title,
      total: base ? base.total : DEFAULTS.total,
      perSet: base ? base.perSet : DEFAULTS.perSet,
      minutes: base ? base.minutes : DEFAULTS.minutes,
      doneArr: base && Array.isArray(base.doneArr) ? base.doneArr : Array.from({ length: DEFAULTS.total }, () => false),
      times: base && Array.isArray(base.times) ? base.times : [],
      tipDismissed: base && base.tipDismissed ? base.tipDismissed : 0,
      xferOpen: false, xferUrl: '', xferAt: 0, xferPaused: false, xferMsg: '', pasteVal: '', pasteErr: '',
      importData: null, importErr: '',
      acc: base && base.acc ? base.acc : 0, runStart: null, running: false,
      dark: sv && typeof sv.dark === 'boolean' ? sv.dark : prefersDark,
      tickType: (sv && sv.tickType) || 'off', endType: (sv && sv.endType) || 'bell',
      vol: sv && typeof sv.vol === 'number' ? sv.vol : 50,
      splash: null, soundOpen: false, editOpen: false, audioState: '',
      fTitle: '', fTotal: String(DEFAULTS.total), fPer: String(DEFAULTS.perSet), fMin: String(DEFAULTS.minutes),
      eTitle: '', eTotal: '', eDone: '', ePer: '', eMin: '',
      hasProgress: !!base
    };
    this.bufs = {};
    this.lastE = this.elapsed();
  }

  /* ---------- Zeit ---------- */
  elapsedExact(st){ st = st || this.state; return st.acc + (st.runStart ? (Date.now() - st.runStart) / 1000 : 0); }
  elapsed(st){ return Math.floor(this.elapsedExact(st)); }
  pauseState(){ return { acc: this.elapsedExact(), runStart: null, running: false }; }

  componentDidMount(){
    this.iv = setInterval(() => {
      const s = this.state;
      if (!s.running) return;
      const e = this.elapsed(), lim = s.minutes * 60;
      if (e !== this.lastE){
        if (this.lastE < lim && e >= lim) this.playEnd();
        else if (e < lim && s.tickType !== 'off' && !isLoop(s.tickType)) this.playTick();
        this.lastE = e;
        this.forceUpdate();
      }
    }, 200);
    this.onKey = (ev) => {
      const tag = (ev.target && ev.target.tagName) || '';
      if (ev.key === 'Escape'){ if (this.state.soundOpen || this.state.editOpen) this.setState({ soundOpen: false, editOpen: false }); else if (this.state.splash) this.setState({ splash: null }); return; }
      if (ev.code !== 'Space' || /INPUT|TEXTAREA|SELECT|BUTTON/.test(tag)) return;
      if (this.state.screen !== 'run' || this.state.soundOpen || this.state.editOpen || this.state.splash) return;
      ev.preventDefault();
      if (this.state.running) this.setState(this.pauseState());
      else if (this.state.doneArr.indexOf(false) !== -1){ this.audio(); this.setState({ running: true, runStart: Date.now() }); }
    };
    window.addEventListener('keydown', this.onKey);
    this.onHide = () => this.save();
    window.addEventListener('pagehide', this.onHide);
    this.applyTheme();
    this.onHash = () => this.checkHash();
    window.addEventListener('hashchange', this.onHash);
    this.checkHash();
  }
  componentWillUnmount(){ window.removeEventListener('hashchange', this.onHash); clearInterval(this.iv); window.removeEventListener('keydown', this.onKey); window.removeEventListener('pagehide', this.onHide); this.stopAmbient(true); }
  componentDidUpdate(){
    this.syncAmbient();
    this.applyTheme();
    this.save();
    const s = this.state, lim = s.minutes * 60, e = this.elapsed(), rem = lim - e;
    const allDone = s.doneArr.indexOf(false) === -1;
    document.title = s.screen === 'run' && (s.running || e > 0) && !allDone
      ? (rem < 0 ? '+' + mmss(-rem) : mmss(rem)) + ' · Korrektur-Timer'
      : 'Korrektur-Timer';
  }
  applyTheme(){
    const cl = document.documentElement.classList;
    cl.toggle('dark', !!this.state.dark); cl.toggle('light', !this.state.dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', this.state.dark ? '#1B1210' : '#FBF3EE');
  }
  /* ---------- Übertragen ---------- */
  async checkHash(){
    const h = location.hash || '';
    const m = h.match(/^#sync=(.+)$/);
    if (!m) return;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    await this.loadCode(decodeURIComponent(m[1]));
  }
  async loadCode(code){
    try {
      const data = fromPayload(await unpackState(code.trim()));
      this.setState(Object.assign(this.pauseState(), { importData: data, importErr: '', xferOpen: false, pasteVal: '', pasteErr: '' }));
      return true;
    } catch (e) {
      this.setState({ importData: null, importErr: 'Der Link ist unvollständig oder beschädigt. Bitte noch einmal vollständig kopieren oder den QR-Code erneut scannen.' });
      return false;
    }
  }
  async openTransfer(){
    const wasRunning = this.state.running;
    const paused = this.pauseState();
    this.setState(Object.assign(paused, { xferOpen: true, xferUrl: '', xferMsg: '', xferPaused: wasRunning, pasteVal: '', pasteErr: '' }));
    if (!this.state.hasProgress) return;
    const st = Object.assign({}, this.state, paused);
    const payload = toPayload(st, paused.acc);
    const code = await packState(payload);
    const url = location.origin + location.pathname + '#sync=' + code;
    this.setState({ xferUrl: url, xferAt: payload.at });
  }
  async copyLink(){
    const url = this.state.xferUrl;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {
      try { const el = document.getElementById('xfer-link'); el.focus(); el.select(); ok = document.execCommand('copy'); } catch (e2) {}
    }
    this.setState({ xferMsg: ok ? 'Link kopiert' : 'Kopieren nicht möglich – bitte den Link oben markieren und kopieren.' });
    clearTimeout(this.msgT); this.msgT = setTimeout(() => this.setState({ xferMsg: '' }), 3000);
  }
  async shareLink(){
    const s = this.state;
    try { await navigator.share({ title: 'Korrektur-Timer: ' + s.title, text: 'Korrekturstand „' + s.title + '“ – zum Weitermachen öffnen:', url: s.xferUrl }); } catch (e) {}
  }
  async pasteImport(){
    const v = (this.state.pasteVal || '').trim();
    const m = v.match(/#sync=([^\s]+)/) || v.match(/^([zj][A-Za-z0-9_-]{10,})$/);
    if (!m){ this.setState({ pasteErr: 'Das sieht nicht nach einem Übertragungs-Link aus.' }); return; }
    const ok = await this.loadCode(decodeURIComponent(m[1]));
    if (!ok) this.setState({ pasteErr: 'Der Link ist unvollständig oder beschädigt.', importErr: '' });
  }
  applyImport(){
    const d = this.state.importData; if (!d) return;
    this.lastE = Math.floor(d.acc);
    this.setState({ importData: null, screen: 'run', hasProgress: true, title: d.title, total: d.total, perSet: d.perSet, minutes: d.minutes,
      doneArr: d.doneArr, times: d.times, acc: d.acc, tipDismissed: d.tipDismissed, runStart: null, running: false,
      splash: null, editOpen: false, soundOpen: false });
  }

  save(){
    const s = this.state;
    const data = { dark: s.dark, tickType: s.tickType, endType: s.endType, vol: s.vol };
    if (s.hasProgress) Object.assign(data, { title: s.title, total: s.total, perSet: s.perSet, minutes: s.minutes, doneArr: s.doneArr, times: s.times, tipDismissed: s.tipDismissed,
      acc: Math.round(this.elapsedExact() * 10) / 10 });
    const str = JSON.stringify(data);
    if (str !== this.lastSaved){ try { localStorage.setItem(STORE, str); this.lastSaved = str; } catch (e) {} }
  }

  /* ---------- Audio ---------- */
  audio(){
    if (!this.ac){ const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; this.ac = new AC(); }
    const ac = this.ac;
    if (!this.unlocked){
      this.unlocked = true;
      try { const b = ac.createBuffer(1, 1, 22050), src = ac.createBufferSource(); src.buffer = b; src.connect(ac.destination); src.start(0); } catch (e) {}
    }
    if (ac.state !== 'running'){
      const p = ac.resume && ac.resume();
      if (p && p.then) p.then(() => this.reportAudio(), () => this.reportAudio()); else this.reportAudio();
      clearTimeout(this.audioCheck); this.audioCheck = setTimeout(() => this.reportAudio(), 700);
    } else if (this.state.audioState !== 'running') this.reportAudio();
    return ac;
  }
  reportAudio(){ const st = this.ac ? this.ac.state : 'none'; if (st !== this.state.audioState) this.setState({ audioState: st }); }
  vol(){ return this.state.vol / 100; }
  buffer(name){
    const ac = this.audio(); if (!ac) return null;
    if (this.bufs[name]) return this.bufs[name];
    const sr = ac.sampleRate;
    const make = (sec, fill) => { const n = Math.floor(sr * sec), b = ac.createBuffer(1, n, sr); fill(b.getChannelData(0), sr, n); return b; };
    let b;
    if (name === 'tick' || name === 'tock'){
      const hi = name === 'tick';
      b = make(0.09, (d, sr, n) => {
        let lp = 0;
        for (let i = 0; i < n; i++){
          const t = i / sr, w = Math.random() * 2 - 1;
          lp += (w - lp) * 0.35;
          const snap = (w - lp) * Math.exp(-t / 0.0018) * 0.9;
          const ring = Math.sin(2 * Math.PI * (hi ? 3100 : 2450) * t) * Math.exp(-t / 0.007) * 0.45;
          const body = Math.sin(2 * Math.PI * (hi ? 1150 : 860) * t) * Math.exp(-t / 0.014) * 0.35;
          d[i] = snap + ring + body;
        }
      });
    } else if (name === 'brown'){
      b = make(12, (d, sr, n) => {
        let last = 0;
        for (let i = 0; i < n; i++){ const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
        const f = Math.floor(sr * 0.5);
        for (let i = 0; i < f; i++){ const k = i / f; d[n - f + i] = d[n - f + i] * (1 - k) + d[i] * k; }
        for (let i = 0; i < f; i++) d[i] = d[n - f + i];
      });
    } else if (name === 'fire'){
      b = make(14, (d, sr, n) => {
        let last = 0, lp = 0;
        for (let i = 0; i < n; i++){
          const w = Math.random() * 2 - 1;
          last = (last + 0.02 * w) / 1.02;
          const t = i / sr, swell = 0.75 + 0.25 * Math.sin(2 * Math.PI * 0.13 * t) * Math.sin(2 * Math.PI * 0.31 * t + 1);
          d[i] = last * 1.6 * swell + w * 0.012;
        }
        let pos = 0;
        while (pos < n){
          pos += Math.floor(sr * (-Math.log(1 - Math.random()) / 9));
          if (pos >= n) break;
          const big = Math.random() < 0.12;
          const len = Math.floor(sr * (big ? 0.02 + Math.random() * 0.03 : 0.002 + Math.random() * 0.008));
          const amp = big ? 0.55 + Math.random() * 0.35 : 0.12 + Math.random() * 0.3;
          const tau = len / 3.5;
          let prev = 0;
          for (let j = 0; j < len && pos + j < n; j++){
            const w = Math.random() * 2 - 1, hp = w - prev; prev = w;
            d[pos + j] += hp * amp * Math.exp(-j / tau);
          }
          if (big && Math.random() < 0.5){
            for (let r = 1; r <= 2 + Math.floor(Math.random() * 3); r++){
              const p2 = pos + Math.floor(sr * (0.015 * r + Math.random() * 0.02));
              const l2 = Math.floor(sr * 0.004);
              for (let j = 0; j < l2 && p2 + j < n; j++) d[p2 + j] += (Math.random() * 2 - 1) * amp * 0.4 * Math.exp(-j / (l2 / 3));
            }
          }
        }
        const f = Math.floor(sr * 0.6);
        for (let i = 0; i < f; i++){ const k = i / f; d[n - f + i] = d[n - f + i] * (1 - k) + d[i] * k; }
        for (let i = 0; i < f; i++) d[i] = d[n - f + i];
      });
    }
    this.bufs[name] = b;
    return b;
  }
  playBuffer(name, gain){
    const ac = this.audio(), b = this.buffer(name); if (!ac || !b) return;
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = b; g.gain.value = gain; src.connect(g); g.connect(ac.destination); src.start();
  }
  playTick(type){
    const ac = this.audio(); if (!ac) return;
    const v = this.vol(), t = type || this.state.tickType;
    if (t === 'clock'){ this.playBuffer('tick', v * 0.55); return; }
    const now = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = 1700;
    g.gain.setValueAtTime(Math.max(0.0001, v * 0.35), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    o.connect(g); g.connect(ac.destination); o.start(now); o.stop(now + 0.05);
  }
  startAmbient(type, gainOverride){
    const ac = this.audio(), b = this.buffer(type); if (!ac || !b) return null;
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = b; src.loop = true;
    const target = gainOverride != null ? gainOverride : this.ambGain(type);
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.linearRampToValueAtTime(target, ac.currentTime + 0.6);
    src.connect(g); g.connect(ac.destination); src.start();
    return { type, src, g };
  }
  ambGain(type){ return this.vol() * (type === 'fire' ? 0.55 : 0.4); }
  stopAmbient(now){
    if (!this.amb) return;
    const a = this.amb, ac = this.ac; this.amb = null;
    try { a.g.gain.cancelScheduledValues(ac.currentTime); a.g.gain.setValueAtTime(a.g.gain.value, ac.currentTime);
      a.g.gain.linearRampToValueAtTime(0.0001, ac.currentTime + (now ? 0.05 : 0.5)); a.src.stop(ac.currentTime + (now ? 0.06 : 0.55)); } catch (e) {}
  }
  syncAmbient(){
    const s = this.state, lim = s.minutes * 60;
    const want = s.running && isLoop(s.tickType) && this.elapsed() < lim && !s.splash;
    if (!want){ this.stopAmbient(); return; }
    if (this.amb && this.amb.type !== s.tickType) this.stopAmbient();
    if (!this.amb){ this.amb = this.startAmbient(s.tickType); return; }
    const g = this.ambGain(s.tickType);
    if (Math.abs((this.amb.lastGain || 0) - g) > 0.001){ this.amb.g.gain.setTargetAtTime(g, this.ac.currentTime, 0.1); this.amb.lastGain = g; }
  }
  playEnd(type){
    const ac = this.audio(); if (!ac) return;
    const t = type || this.state.endType;
    const loud = Math.min(1, this.vol() * 1.35 + 0.08);
    const out = ac.createGain(); out.gain.value = loud; out.connect(ac.destination);
    const T = ac.currentTime + 0.03;
    const tone = (f, start, dur, peak, wave, attack) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = wave || 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(peak, start + (attack || 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(out); o.start(start); o.stop(start + dur + 0.05); return o;
    };
    if (t === 'bell'){
      [0, 0.34, 0.68].forEach((off) => {
        const s0 = T + off;
        [[2093, 0.32, 1.6], [2093 * 2.76, 0.12, 0.7], [2093 * 5.4, 0.05, 0.35], [2093 * 1.002, 0.18, 1.4]].forEach(([f, p, d]) => tone(f, s0, d, p, 'sine', 0.002));
        const n = ac.createBufferSource(), nb = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.01), ac.sampleRate), nd = nb.getChannelData(0);
        for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * Math.exp(-i / (nd.length / 4)) * 0.3;
        n.buffer = nb; n.connect(out); n.start(s0);
      });
    } else if (t === 'bowl'){
      const f = 196;
      [[f, 0.62, 11], [f * 1.006, 0.44, 11], [f * 2.71, 0.26, 7.5], [f * 2.725, 0.18, 7.5], [f * 5.13, 0.1, 4.5], [f * 8.1, 0.04, 2.5]].forEach(([fr, p, d]) => tone(fr, T, d, p, 'sine', 0.015));
    } else if (t === 'beep'){
      [0, 0.36, 0.72].forEach((off) => { tone(1000, T + off, 0.22, 0.32, 'sine', 0.005); tone(2000, T + off, 0.22, 0.05, 'sine', 0.005); });
    } else if (t === 'horn'){
      [[0, 330, 0.17], [0.24, 392, 0.17], [0.48, 494, 0.34]].forEach(([off, base, dur]) => {
        const s0 = T + off;
        const o = ac.createOscillator(), o2 = ac.createOscillator(), bp = ac.createBiquadFilter(), g = ac.createGain();
        o.type = 'sawtooth'; o2.type = 'square';
        o.frequency.setValueAtTime(base * 0.94, s0); o.frequency.linearRampToValueAtTime(base, s0 + 0.04); o.frequency.linearRampToValueAtTime(base * 1.1, s0 + dur);
        o2.frequency.setValueAtTime(base * 0.95, s0); o2.frequency.linearRampToValueAtTime(base * 1.11, s0 + dur);
        bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 1.3;
        g.gain.setValueAtTime(0.0001, s0); g.gain.exponentialRampToValueAtTime(0.5, s0 + 0.02);
        g.gain.setValueAtTime(0.5, s0 + dur - 0.04); g.gain.exponentialRampToValueAtTime(0.0001, s0 + dur);
        o.connect(bp); o2.connect(bp); bp.connect(g); g.connect(out);
        o.start(s0); o2.start(s0); o.stop(s0 + dur + 0.02); o2.stop(s0 + dur + 0.02);
      });
    }
  }
  previewTick(type){
    if (type === 'off') return;
    if (isLoop(type)){
      if (this.prev) return;
      const p = this.startAmbient(type); if (!p) return;
      this.prev = p;
      setTimeout(() => { const ac = this.ac; try { p.g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.15); p.src.stop(ac.currentTime + 0.8); } catch (e) {} this.prev = null; }, 3000);
    } else {
      this.playTick(type); for (let i = 1; i < 4; i++) setTimeout(() => this.playTick(type), i * 1000);
    }
  }

  /* Vorschau der Aufteilung. pattern: Array mit erledigten Arbeiten (oder null) */
  preview(tStr, pStr, mStr, dStr, pattern){
    const t = parseInt(tStr, 10), p0 = parseInt(pStr, 10), m = parseInt(mStr, 10);
    const d = dStr === null ? 0 : parseInt(dStr, 10);
    const out = { t, p: p0, m, d, invalid: false, sets: '', time: '', groups: [], openText: '–' };
    if (!(t >= 1 && t <= 300 && p0 >= 1 && m >= 1 && m <= 240)){ out.invalid = true; out.sets = 'Bitte gültige Zahlen eingeben'; return out; }
    if (!(d >= 0 && d <= t)){ out.invalid = true; out.sets = 'Korrigiert muss zwischen 0 und ' + t + ' liegen.'; return out; }
    const p = Math.min(p0, t), full = Math.floor(t / p), rest = t % p;
    out.p = p;
    const arr = this.buildArr(t, d, pattern);
    out.arr = arr;
    out.sets = stapel(full) + ' à ' + plural(p) + (rest ? ' + 1 Stapel mit ' + plural(rest) : '');
    out.openText = String(t - d);
    out.time = dStr === null ? 'Rechnerisch ' + hm(t * m) + ' reine Arbeitszeit' : 'Noch ' + plural(t - d) + ' · rechnerisch ' + hm((t - d) * m);
    for (let i = 0; i < Math.ceil(t / p) && i < 40; i++){
      const n = Math.min(p, t - i * p);
      out.groups.push({ dots: Array.from({ length: n }, (_, j) => ({ cls: arr[i * p + j] ? 'done' : 'open' })) });
    }
    return out;
  }
  /* Behalte das bisherige Abhak-Muster, solange die Zahl der erledigten gleich bleibt; sonst die ersten d als erledigt */
  buildArr(t, d, pattern){
    if (pattern){
      const a = Array.from({ length: t }, (_, i) => !!pattern[i]);
      if (a.filter(Boolean).length === d) return a;
    }
    return Array.from({ length: t }, (_, i) => i < d);
  }


  /* ---------- Darstellung ---------- */
  render(_, s){
    const dark = s.dark;
    const lim = s.minutes * 60, el = this.elapsed(), rem = lim - el, over = rem < 0;
    const arr = s.doneArr;
    const done = arr.filter(Boolean).length;
    const curIdx = arr.indexOf(false);
    const allDone = curIdx === -1;
    const setCount = Math.ceil(s.total / s.perSet);
    const curSet = allDone ? setCount - 1 : Math.floor(curIdx / s.perSet);
    const sizeOf = (i) => Math.min(s.perSet, s.total - i * s.perSet);
    const stackDone = (a, i) => { for (let k = i * s.perSet; k < i * s.perSet + sizeOf(i); k++) if (!a[k]) return false; return true; };
    const open = s.total - done;
    const curNo = allDone ? s.total : curIdx + 1;
    const deg = Math.round(Math.min(el / lim, 1) * 360);
    const tickOpts = [{ id: 'off', label: 'Kein Ticken', loop: false }].concat(TICKS);
    const tickLabel = tickOpts.find((o) => o.id === s.tickType).label;
    const endLabel = ENDS.find((o) => o.id === s.endType).label;

    /* ---------- Tempo-Auswertung ---------- */
    const measured = fitTimes(s.times, arr).filter((x) => typeof x === 'number');
    const nMeas = measured.length;
    const avgSec = nMeas ? measured.reduce((a, b) => a + b, 0) / nMeas : 0;
    const hasTempo = nMeas >= MIN_MEASURED;
    const planSec = s.minutes * 60;
    const dev = hasTempo ? (avgSec - planSec) / planSec : 0;
    const devPct = Math.round(dev * 100);
    const sugMin = Math.max(1, Math.round(avgSec / 60));
    const showTip = nMeas >= TIP_MEASURED && Math.abs(dev) >= TIP_DEVIATION && sugMin !== s.minutes && s.tipDismissed !== sugMin;
    const fmtAvg = (sec) => { const m = Math.floor(sec / 60), r = Math.round(sec % 60); return r === 60 ? (m + 1) + ':00' : m + ':' + pad(r); };
    const tempoRemain = hm(Math.round(avgSec * open / 60));
    const diffMin = Math.round(avgSec * open / 60) - open * s.minutes;
    const fastest = nMeas ? Math.min(...measured) : 0, slowest = nMeas ? Math.max(...measured) : 0;

    const toggleDot = (idx) => {
      const a = arr.slice(); a[idx] = !a[idx];
      const nc = a.indexOf(false);
      const t = fitTimes(s.times, a);
      this.setState(nc !== curIdx ? { doneArr: a, times: t, acc: 0, runStart: null, running: false } : { doneArr: a, times: t });
      if (nc !== curIdx) this.lastE = 0;
    };
    const finish = () => {
      if (allDone) return;
      const a = arr.slice(); a[curIdx] = true;
      const left = a.filter((x) => !x).length;
      const st = Math.floor(curIdx / s.perSet);
      let splash = null;
      if (left === 0) splash = { eyebrow: 'Alles geschafft', title: 'Alles korrigiert!', msg: 'Alle ' + s.total + ' Arbeiten sind durch. Feierabend für den Rotstift.', meta: s.title, btn: 'Schließen' };
      else if (stackDone(a, st)) splash = { eyebrow: 'Stapel ' + (st + 1) + ' geschafft', title: 'Zeit für eine Pause.', msg: MOTIV[st % MOTIV.length],
        meta: 'Noch ' + plural(left) + ' · ' + hm(left * s.minutes), btn: 'Pause beendet' };
      const t = fitTimes(s.times, arr); const sec = Math.round(this.elapsedExact());
      t[curIdx] = sec >= MIN_SECONDS ? sec : null;
      this.lastE = 0;
      this.setState({ doneArr: a, times: t, acc: 0, runStart: null, running: false, splash });
    };
    const start = () => { this.audio(); this.lastE = this.elapsed(); this.setState({ running: true, runStart: Date.now() }); };
    const pause = () => this.setState(this.pauseState());

    const header = html`
      <header class="top">
        <div class="brand"><span class="mark" aria-hidden="true"></span>
          <div><p class="eyebrow">Korrektur-Timer</p><h1 class="title">${s.screen === 'run' ? s.title : 'Neue Korrektur'}</h1></div></div>
        <div class="top-actions">
          ${s.screen === 'run' && html`<button class="iconbtn" onClick=${() => this.setState(Object.assign(this.pauseState(), { screen: 'setup', fTitle: '', fTotal: String(s.total), fPer: String(s.perSet), fMin: String(s.minutes) }))} aria-label="Neue Korrektur anlegen" title="Neue Korrektur">${I.plus}</button>`}
          <button class="iconbtn" onClick=${() => this.openTransfer()} aria-label="Auf anderes Gerät übertragen" title="Übertragen">${I.xfer}</button>
          <button class="iconbtn" onClick=${() => { this.audio(); this.setState({ soundOpen: true }); }} aria-label="Klänge auswählen" title="Klänge">${I.note}</button>
          <button class="iconbtn" onClick=${() => this.setState({ dark: !dark })} aria-label=${dark ? 'Hellen Modus einschalten' : 'Dunklen Modus einschalten'} title="Hell/Dunkel">${dark ? I.sun : I.moon}</button>
          <a class="iconbtn" href="about.html" aria-label="Über die App" title="Über die App">${I.info}</a>
        </div>
      </header>`;

    let main;
    if (s.screen === 'run'){
      main = html`
      <main class="layout">
        <section class=${'card timer ' + (over && !allDone ? 'over' : s.running ? 'running' : '')} aria-label="Timer">
          <p class="t-label">Arbeit ${curNo} von ${s.total} <span class="sep">·</span> Stapel ${curSet + 1}, ${allDone ? sizeOf(curSet) : curIdx - curSet * s.perSet + 1}/${sizeOf(curSet)}</p>
          <div class="ring" style=${'background: conic-gradient(var(--ringc) ' + deg + 'deg, var(--track) 0deg)'}>
            <div class="ring-in" role="timer" aria-live="off">
              <span class="time">${allDone ? 'fertig' : over ? '+' + mmss(-rem) : mmss(rem)}</span>
              <span class="t-sub">${allDone ? 'alles korrigiert' : over ? (s.running ? 'über der Zeit' : 'über der Zeit · pausiert') : s.running ? 'läuft · von ' + mmss(lim) : el > 0 ? 'pausiert · von ' + mmss(lim) : 'bereit · ' + mmss(lim)}</span>
            </div>
          </div>
          <div class="controls">
            ${!s.running && !allDone && html`<button class="btn primary" onClick=${start}>${el > 0 ? 'Weiter' : 'Arbeit ' + curNo + ' starten'}</button>`}
            ${s.running && html`<button class="btn ghost" onClick=${pause}>Pause</button>`}
            <button class="btn done" onClick=${finish} disabled=${allDone}>${I.check}<span>Arbeit fertig</span></button>
          </div>
          <div class="sound">
            <div class="snd-row">
              <label class="vol"><span class="sr">Lautstärke</span>${I.spk}<input type="range" min="0" max="100" value=${s.vol} onInput=${(e) => this.setState({ vol: parseInt(e.target.value, 10) })} /></label>
              <span class="volnum">${s.vol} %</span>
            </div>
            <button class="link soft" onClick=${() => { this.audio(); this.setState({ soundOpen: true }); }}>${(s.tickType === 'off' ? 'Kein Ticken' : tickLabel) + ' · Ende: ' + endLabel}</button>
          </div>
          <p class="snd-hint">Punkte in der Stapel-Liste lassen sich per Klick an- und abhaken · <kbd>Leertaste</kbd> Start/Pause</p>
        </section>
        <div class="side">
          <section class="card dash" aria-label="Stand">
            <div class="dash-head"><p class="eyebrow">Rechnerisch noch</p>
              <button class="btn small ghost" onClick=${() => this.setState(Object.assign(this.pauseState(), { editOpen: true, eTitle: s.title, eTotal: String(s.total), eDone: String(done), ePer: String(s.perSet), eMin: String(s.minutes) }))}>${I.edit}<span>Bearbeiten</span></button></div>
            <div class="compare">
              <div class="cmp plan">
                <span class="cmp-l">Nach Plan</span>
                <span class="remain">${hm(open * s.minutes)}</span>
                <span class="cmp-s">${s.minutes} min pro Arbeit</span>
              </div>
              <div class=${'cmp tempo' + (hasTempo ? '' : ' empty')}>
                <span class="cmp-l">Nach deinem Tempo</span>
                ${hasTempo ? html`
                  <span class="remain">${tempoRemain}</span>
                  <span class="cmp-s">Ø ${fmtAvg(avgSec)} min pro Arbeit${open > 0 && diffMin !== 0 ? html` · <b class=${diffMin > 0 ? 'slower' : 'faster'}>${diffMin > 0 ? '+' : '−'}${hm(Math.abs(diffMin))}</b>` : ''}</span>`
                : html`
                  <span class="remain muted">–</span>
                  <span class="cmp-s">${nMeas === 0 ? 'erscheint, sobald du Arbeiten mit „Arbeit fertig“ abschließt' : 'noch eine Arbeit mit Timer, dann geht’s los'}</span>`}
              </div>
            </div>
            <p class="meta">reine Arbeitszeit für ${open} offene Arbeiten${hasTempo ? ' · gemessen: ' + nMeas + ' ' + (nMeas === 1 ? 'Arbeit' : 'Arbeiten') + ', schnellste ' + fmtAvg(fastest) + ', längste ' + fmtAvg(slowest) : ''}</p>
            ${showTip && html`<div class="tip" role="status">
              <p><strong>${dev > 0 ? 'Du brauchst im Schnitt länger als geplant.' : 'Du bist schneller als geplant.'}</strong> Ø ${fmtAvg(avgSec)} statt ${s.minutes}:00 min (${devPct > 0 ? '+' : ''}${devPct} %). Zeit pro Arbeit auf ${sugMin} min anpassen?</p>
              <div class="tip-actions">
                <button class="btn small primary" onClick=${() => this.setState({ minutes: sugMin })}>Auf ${sugMin} min setzen</button>
                <button class="btn small ghost" onClick=${() => this.setState({ tipDismissed: sugMin })}>Nein, danke</button>
              </div>
            </div>`}
            <div class="progress"><div class="progress-fill" style=${'width: ' + Math.round(done / s.total * 100) + '%'}></div></div>
            <div class="stats">
              <div class="stat"><span class="stat-v">${done}<small>/${s.total}</small></span><span class="stat-l">geschafft</span></div>
              <div class="stat"><span class="stat-v">${open}</span><span class="stat-l">offen</span></div>
              <div class="stat"><span class="stat-v">${Array.from({ length: setCount }, (_, i) => stackDone(arr, i)).filter(Boolean).length}<small>/${setCount}</small></span><span class="stat-l">Stapel fertig</span></div>
              <div class="stat"><span class="stat-v">${Math.round(done / s.total * 100)}<small> %</small></span><span class="stat-l">erledigt</span></div>
            </div>
          </section>
          <section class="card sets" aria-label="Stapel">
            <h2 class="h2">Stapel</h2>
            <ol class="setlist">
              ${Array.from({ length: setCount }, (_, i) => {
                const start0 = i * s.perSet, size = sizeOf(i);
                let doneIn = 0;
                const dots = Array.from({ length: size }, (_, j) => {
                  const idx = start0 + j, isDone = arr[idx];
                  if (isDone) doneIn++;
                  const cls = isDone ? 'done' : idx === curIdx ? (s.running ? 'current live' : 'current') : 'open';
                  const label = 'Arbeit ' + (idx + 1) + (isDone ? ' – erledigt, zum Zurücknehmen klicken' : ' – als erledigt abhaken');
                  return html`<button class="dotbtn" onClick=${() => toggleDot(idx)} aria-pressed=${isDone} aria-label=${label} title=${label}><span class=${'dot ' + cls}></span></button>`;
                });
                const st = doneIn === size ? 'done' : (curIdx >= start0 && curIdx < start0 + size ? 'active' : 'open');
                return html`<li class=${'set ' + st}>
                  <span class="set-name">Stapel ${i + 1}</span>
                  <span class="dots">${dots}</span>
                  <span class="set-meta">${plural(size) + ' · ' + hm(size * s.minutes)}</span>
                  <span class="pill">${st === 'done' ? 'erledigt' : st === 'active' ? 'in Arbeit' : doneIn ? doneIn + '/' + size : 'offen'}</span>
                </li>`;
              })}
            </ol>
          </section>
        </div>
      </main>`;
    } else {
      const pv = this.preview(s.fTotal, s.fPer, s.fMin, null, null);
      main = html`
      <main class="setup-wrap">
        <section class="card setup" aria-label="Neue Korrektur">
          <h2 class="h2">Was liegt vor dir?</h2>
          <p class="meta">Der Fortschritt wird im Browser gespeichert – du kannst die Seite schließen und später weitermachen.</p>
          ${!s.hasProgress && html`<button class="link soft left" onClick=${() => this.openTransfer()}>${I.xfer}<span>Stand von einem anderen Gerät übernehmen</span></button>`}
          ${s.hasProgress && html`<p class="warn">Achtung: Eine neue Korrektur ersetzt den aktuellen Stand („${s.title}“, ${done}/${s.total} geschafft).</p>`}
          <div class="fields">
            <label class="field wide"><span>Bezeichnung</span><input type="text" placeholder="z. B. Englisch 11a · Klausur" value=${s.fTitle} onInput=${(e) => this.setState({ fTitle: e.target.value })} /></label>
            <label class="field"><span>Arbeiten insgesamt</span><input type="number" min="1" max="300" value=${s.fTotal} onInput=${(e) => this.setState({ fTotal: e.target.value })} /></label>
            <label class="field"><span>Arbeiten pro Stapel</span><input type="number" min="1" value=${s.fPer} onInput=${(e) => this.setState({ fPer: e.target.value })} /></label>
            <label class="field"><span>Minuten pro Arbeit</span><input type="number" min="1" max="240" value=${s.fMin} onInput=${(e) => this.setState({ fMin: e.target.value })} /></label>
          </div>
          <div class="preview">
            <p class="preview-main">${pv.sets}</p>
            <p class="meta">${pv.time}</p>
            <div class="pv-groups" aria-hidden="true">${pv.groups.map((g) => html`<span class="dots pv">${g.dots.map(() => html`<span class="dot open"></span>`)}</span>`)}</div>
          </div>
          <div class="controls end">
            ${s.hasProgress && html`<button class="btn ghost" onClick=${() => this.setState({ screen: 'run' })}>Abbrechen</button>`}
            <button class="btn primary" disabled=${pv.invalid} onClick=${() => { if (pv.invalid) return; this.lastE = 0;
              this.setState({ screen: 'run', hasProgress: true, title: s.fTitle.trim() || 'Korrektur', total: pv.t, perSet: pv.p, minutes: pv.m, doneArr: pv.arr, times: [], tipDismissed: 0, acc: 0, runStart: null, running: false }); }}>Korrektur beginnen</button>
          </div>
        </section>
      </main>`;
    }

    let xferModal = null;
    if (s.xferOpen){
      const sm = s.hasProgress ? summary(s) : null;
      const canShare = typeof navigator.share === 'function';
      const mail = 'mailto:?subject=' + encodeURIComponent('Korrektur-Timer: ' + s.title) + '&body=' + encodeURIComponent('Korrekturstand zum Weitermachen:\n\n' + s.xferUrl);
      xferModal = html`
      <div class="modal" role="dialog" aria-modal="true" aria-label="Übertragen" onClick=${(e) => { if (e.target === e.currentTarget) this.setState({ xferOpen: false }); }}>
        <div class="modal-card">
          <div class="modal-head"><h2 class="h2">${s.hasProgress ? 'Auf anderes Gerät übertragen' : 'Stand übernehmen'}</h2><button class="iconbtn" onClick=${() => this.setState({ xferOpen: false })} aria-label="Schließen">${I.x}</button></div>
          ${s.hasProgress && html`
            <div class="xfer-send">
              <div class="qr-wrap">${s.xferUrl ? html`<${QR} text=${s.xferUrl} />` : html`<div class="qr-wait">Code wird erstellt …</div>`}</div>
              <div class="xfer-info">
                <p class="xfer-title">${sm.title}</p>
                <p class="meta">${sm.done}/${sm.total} korrigiert · ${sm.perSet} pro Stapel · ${sm.minutes} min pro Arbeit${sm.nMeas ? ' · Ø ' + fmtClock(sm.avg) + ' min aus ' + sm.nMeas + ' gemessenen' : ''}</p>
                <p class="meta">Stand: ${fmtWhen(s.xferAt)}</p>
                <p class="xfer-how"><strong>Mit Kamera:</strong> QR-Code mit dem anderen Gerät scannen.<br/><strong>Ohne Kamera:</strong> Link teilen oder kopieren und am anderen Gerät öffnen.</p>
              </div>
            </div>
            ${s.xferPaused && html`<p class="notice">Der Timer wurde angehalten, damit die Zeit nicht auf zwei Geräten gleichzeitig läuft.</p>`}
            <label class="field"><span>Übertragungs-Link</span><input id="xfer-link" type="text" readonly value=${s.xferUrl} onFocus=${(e) => e.target.select()} /></label>
            <div class="xfer-actions">
              ${canShare && html`<button class="btn primary" disabled=${!s.xferUrl} onClick=${() => this.shareLink()}>${I.share}<span>Teilen …</span></button>`}
              <button class=${'btn ' + (canShare ? 'ghost' : 'primary')} disabled=${!s.xferUrl} onClick=${() => this.copyLink()}>${I.copy}<span>Link kopieren</span></button>
              <a class="btn ghost" href=${mail}>${I.mail}<span>Per E-Mail</span></a>
            </div>
            ${s.xferMsg && html`<p class="ok-msg" role="status">${s.xferMsg}</p>`}
            <p class="meta">Enthalten ist alles zum Weitermachen: Name, Anzahl, Stapel, eingestellte Zeit, jedes Häkchen, alle gemessenen Zeiten und die laufende Zeit. Keine Namen von Schülerinnen und Schülern. Was du danach hier noch abhakst, steckt nicht im Link.</p>
            <hr class="sep-line"/>`}
          <p class="eyebrow">${s.hasProgress ? 'Oder: Stand von einem anderen Gerät empfangen' : 'Link vom anderen Gerät einfügen'}</p>
          <div class="paste-row">
            <label class="field grow"><span class="sr">Übertragungs-Link einfügen</span><input type="text" placeholder="Link hier einfügen" value=${s.pasteVal} onInput=${(e) => this.setState({ pasteVal: e.target.value, pasteErr: '' })} onKeyDown=${(e) => { if (e.key === 'Enter') this.pasteImport(); }} /></label>
            <button class="btn ghost" disabled=${!s.pasteVal.trim()} onClick=${() => this.pasteImport()}>Prüfen</button>
          </div>
          ${s.pasteErr && html`<p class="err-msg" role="alert">${s.pasteErr}</p>`}
          <p class="meta">Praktisch, wenn die App auf dem iPad als Symbol auf dem Home-Bildschirm liegt: Den Link dann kopieren und hier einfügen.</p>
        </div>
      </div>`;
    }

    let importModal = null;
    if (s.importData || s.importErr){
      const d = s.importData;
      const inc = d ? summary(d) : null;
      const here = s.hasProgress ? summary(s) : null;
      importModal = html`
      <div class="modal" role="dialog" aria-modal="true" aria-label="Stand übernehmen">
        <div class="modal-card">
          <div class="modal-head"><h2 class="h2">${d ? 'Stand übernehmen?' : 'Link nicht lesbar'}</h2><button class="iconbtn" onClick=${() => this.setState({ importData: null, importErr: '' })} aria-label="Schließen">${I.x}</button></div>
          ${s.importErr ? html`<p class="err-msg">${s.importErr}</p>` : html`
            <div class="cmp-grid">
              <div class="cmp-col incoming">
                <span class="cmp-l">Aus dem Link</span>
                <p class="xfer-title">${inc.title}</p>
                <p class="big">${inc.done}<small>/${inc.total}</small></p>
                <p class="meta">${inc.open} offen · ${inc.perSet} pro Stapel · ${inc.minutes} min</p>
                <p class="meta">${inc.nMeas ? 'Ø ' + fmtClock(inc.avg) + ' min aus ' + inc.nMeas + ' gemessenen' : 'noch keine gemessenen Zeiten'}</p>
                <p class="meta">Stand: ${fmtWhen(d.at)}</p>
              </div>
              <div class="cmp-col">
                <span class="cmp-l">Auf diesem Gerät</span>
                ${here ? html`
                  <p class="xfer-title">${here.title}</p>
                  <p class="big">${here.done}<small>/${here.total}</small></p>
                  <p class="meta">${here.open} offen · ${here.perSet} pro Stapel · ${here.minutes} min</p>
                  <p class="meta">${here.nMeas ? 'Ø ' + fmtClock(here.avg) + ' min aus ' + here.nMeas + ' gemessenen' : 'noch keine gemessenen Zeiten'}</p>`
                : html`<p class="meta">Noch keine Korrektur angelegt.</p>`}
              </div>
            </div>
            ${here && here.done > inc.done && html`<p class="warn">Achtung: Auf diesem Gerät ist mehr abgehakt als im Link. Beim Übernehmen geht das verloren.</p>`}
            <p class="meta">Übernehmen ersetzt den Korrekturstand auf diesem Gerät. Klänge, Lautstärke und Hell/Dunkel bleiben, wie sie hier eingestellt sind.</p>
            <div class="controls end">
              <button class="btn ghost" onClick=${() => this.setState({ importData: null })}>${here ? 'Hier behalten' : 'Abbrechen'}</button>
              <button class="btn primary" onClick=${() => this.applyImport()}>Übernehmen</button>
            </div>`}
        </div>
      </div>`;
    }

    let soundModal = null;
    if (s.soundOpen){
      const blocked = s.audioState !== '' && s.audioState !== 'running';
      soundModal = html`
      <div class="modal" role="dialog" aria-modal="true" aria-label="Klänge" onClick=${(e) => { if (e.target === e.currentTarget) this.setState({ soundOpen: false }); }}>
        <div class="modal-card">
          <div class="modal-head"><h2 class="h2">Klänge</h2><button class="iconbtn" onClick=${() => this.setState({ soundOpen: false })} aria-label="Schließen">${I.x}</button></div>
          ${blocked && html`<p class="notice">Der Browser hält den Ton noch zurück. Klick einmal auf ▶, dann ist er freigegeben.</p>`}
          <p class="eyebrow">Ticken während der Arbeit</p>
          <div class="opts">
            ${tickOpts.map((o) => html`<div class=${s.tickType === o.id ? 'opt on' : 'opt'}>
              <label class="opt-main"><input type="radio" name="tick" checked=${s.tickType === o.id} onChange=${() => { this.audio(); this.setState({ tickType: o.id }); }} />
                <span class="opt-text"><span class="opt-label">${o.label}</span><span class="opt-hint">${o.id === 'off' ? 'still arbeiten' : o.loop ? 'durchgehend' : 'im Sekundentakt'}</span></span></label>
              ${o.id !== 'off' && html`<button class="play" onClick=${() => { this.audio(); this.previewTick(o.id); }} aria-label=${o.label + ' probehören'}>${I.play}</button>`}
            </div>`)}
          </div>
          <p class="eyebrow">Endsignal, wenn die Zeit um ist</p>
          <div class="opts">
            ${ENDS.map((o) => html`<div class=${s.endType === o.id ? 'opt on' : 'opt'}>
              <label class="opt-main"><input type="radio" name="end" checked=${s.endType === o.id} onChange=${() => { this.audio(); this.setState({ endType: o.id }); this.playEnd(o.id); }} />
                <span class="opt-text"><span class="opt-label">${o.label}</span></span></label>
              <button class="play" onClick=${() => { this.audio(); this.playEnd(o.id); }} aria-label=${o.label + ' probehören'}>${I.play}</button>
            </div>`)}
          </div>
          <p class="meta">Die Lautstärke stellst du unter dem Timer ein; das Endsignal klingt etwas lauter. Bei Zeitende stoppt das Ticken.</p>
          <div class="controls end"><button class="btn primary" onClick=${() => this.setState({ soundOpen: false })}>Fertig</button></div>
        </div>
      </div>`;
    }

    let editModal = null;
    if (s.editOpen){
      const ev = this.preview(s.eTotal, s.ePer, s.eMin, s.eDone, arr);
      editModal = html`
      <div class="modal" role="dialog" aria-modal="true" aria-label="Korrektur bearbeiten" onClick=${(e) => { if (e.target === e.currentTarget) this.setState({ editOpen: false }); }}>
        <div class="modal-card">
          <div class="modal-head"><h2 class="h2">Korrektur bearbeiten</h2><button class="iconbtn" onClick=${() => this.setState({ editOpen: false })} aria-label="Schließen">${I.x}</button></div>
          <p class="meta">Dein Abhak-Stand bleibt erhalten. Änderst du „Bereits korrigiert“, werden die ersten Arbeiten entsprechend abgehakt.</p>
          <div class="fields">
            <label class="field wide"><span>Bezeichnung</span><input type="text" value=${s.eTitle} onInput=${(e) => this.setState({ eTitle: e.target.value })} /></label>
            <label class="field"><span>Arbeiten insgesamt</span><input type="number" min="1" max="300" value=${s.eTotal} onInput=${(e) => this.setState({ eTotal: e.target.value })} /></label>
            <label class="field"><span>Bereits korrigiert</span><input type="number" min="0" value=${s.eDone} onInput=${(e) => this.setState({ eDone: e.target.value })} /></label>
            <div class="field"><span>Noch offen</span><output class="ro">${ev.openText}</output></div>
            <label class="field"><span>Arbeiten pro Stapel</span><input type="number" min="1" value=${s.ePer} onInput=${(e) => this.setState({ ePer: e.target.value })} /></label>
            <label class="field"><span>Minuten pro Arbeit</span><input type="number" min="1" max="240" value=${s.eMin} onInput=${(e) => this.setState({ eMin: e.target.value })} /></label>
          </div>
          <div class="preview">
            <p class="preview-main">${ev.sets}</p>
            <p class="meta">${ev.time}</p>
            <div class="pv-groups" aria-hidden="true">${ev.groups.map((g) => html`<span class="dots pv">${g.dots.map((d) => html`<span class=${'dot ' + d.cls}></span>`)}</span>`)}</div>
          </div>
          <div class="controls end">
            <button class="btn ghost" onClick=${() => this.setState({ editOpen: false })}>Abbrechen</button>
            <button class="btn primary" disabled=${ev.invalid} onClick=${() => { if (ev.invalid) return;
              const nc = ev.arr.indexOf(false);
              const patch = { editOpen: false, title: s.eTitle.trim() || s.title, total: ev.t, perSet: ev.p, minutes: ev.m, doneArr: ev.arr, times: fitTimes(s.times, ev.arr) };
              if (nc !== curIdx){ patch.acc = 0; patch.runStart = null; patch.running = false; this.lastE = 0; }
              this.setState(patch); }}>Übernehmen</button>
          </div>
        </div>
      </div>`;
    }

    const sp = s.splash;
    const splash = sp && html`
      <div class="splash" role="dialog" aria-modal="true" aria-label=${sp.eyebrow}>
        <div class="splash-card">
          <span class="splash-mark" aria-hidden="true"></span>
          <p class="eyebrow">${sp.eyebrow}</p>
          <h2 class="splash-title">${sp.title}</h2>
          <p class="splash-msg">${sp.msg}</p>
          <p class="meta">${sp.meta}</p>
          <button class="btn primary" onClick=${() => this.setState({ splash: null })}>${sp.btn}</button>
        </div>
      </div>`;

    return html`<div class=${'app ' + (dark ? 'dark' : 'light')}>
      ${header}
      ${main}
      <footer class="foot"><a href="about.html">Über die App</a><span>Daten bleiben in deinem Browser</span></footer>
      ${soundModal}${editModal}${xferModal}${importModal}${splash}
    </div>`;
  }
}

render(html`<${App} />`, document.getElementById('app'));

if ('serviceWorker' in navigator && location.protocol === 'https:'){
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
