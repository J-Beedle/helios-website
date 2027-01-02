/* Helios in the browser: MMS1 at the electron diffusion region of 16 October 2015 (Burch et al. 2016), in a
 * workspace like the app's. An overview strip with its orange focus window, MMS1's data panel (FGM, and FPI moments
 * and spectra, survey and burst) and the HSO view (hsoview.js, drawn as Helios draws it) all run on one clock.
 * The data are MMS Level 2, cut down by helios_website_tools/prepare_hso_demo.py into assets/data/hso/.
 */
(function () {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const SYS = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
  const MONO = 'ui-monospace, "SF Mono", Menlo, "IBM Plex Mono", monospace';
  const COL = { x: "#001af2", y: "#008000", z: "#d90d0d", mag: "#000000", ni: "#001af2", ne: "#ff9900", perp: "#d90d0d", par: "#001af2" };   // Helios's PlotColor
  const INK = "#1d1d22", INK2 = "rgba(29,29,34,0.6)", RULE = "rgba(29,29,34,0.16)", ORANGE = "#f39a1e";
  // live.html sets HSO_SOURCE (hso-live.js): the same screens on data fetched from the archives for any moment
  const SRC = window.HSO_SOURCE || null, LIVE = !!SRC;
  const LENS_ASKED = window.Lens ? Lens.fromLink(location.search) : null;   // the lens that the address names, before the page writes there itself (js/lens.js)
  /** Goes to another moment: `u` is this address with the new ?t= in it. (js/lens.js notes the present's lens, for the button Now there.) */
  const goTo = (u) => { if (window.Lens) Lens.left(location.search, SRC.now ? "now" : new URLSearchParams(location.search).get("t"), u.searchParams.get("t")); location.assign(u); };
  // live: a window opened in a tab of its own (?solo=mms1 …, the green button), or the HSO screen alone (?solo=hso)
  const SOLO = LIVE ? new URLSearchParams(location.search).get("solo") : null;
  // app.html: the HSO screen as the whole page (no workspace below it, no page to scroll)
  const APP = LIVE && document.body.classList.contains("helios-app");
  /** The app keeps what is on screen in its address (view and scale in the hash, open windows in ?open=), so a link
   *  gives the same screen back. */
  const hashSet = (k, v) => { const h = new URLSearchParams(location.hash.slice(1)); h.set(k, v); history.replaceState(null, "", `${location.pathname}${location.search}#${h}`); };
  /** This page at the same moment, showing one window: its craft, subplots, time range and pin. */
  function soloURL(W) {
    const u = new URL(location.href), C = W.cfg, A = W.app;
    for (const k of ["solo", "stack", "a", "b", "pin", "nc"]) u.searchParams.delete(k);
    u.searchParams.set("solo", String(W.n));
    if (C.stack) u.searchParams.set("stack", W.stackWith(W.awaited()).join(","));   // (with the rows that are still on their way)
    u.searchParams.set("a", A.a.toFixed(3)); u.searchParams.set("b", A.b.toFixed(3));
    if (W.host && W.host.pinned != null) u.searchParams.set("pin", W.host.pinned.toFixed(3));
    u.hash = "";
    return u.toString();
  }
  const openSolo = (W) => window.open(soloURL(W), "_blank", "noopener");
  let T0 = SRC ? SRC.t0 : Date.UTC(2015, 9, 16, 11, 0, 0);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // a jet-like scale for the spectrograms, as Helios and SPEDAS draw them; the live page uses Helios's own
  // (MMSStackPlot.jetColor, MATLAB's jet: dark blue, blue, cyan, yellow, red, dark red)
  const LUT = (window.HSO_SOURCE) ? (() => {
    const out = new Uint8ClampedArray(256 * 3), c = (x) => Math.min(Math.max(x, 0), 1);
    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      out[i * 3] = 255 * c(Math.min(4 * t - 1.5, -4 * t + 4.5)); out[i * 3 + 1] = 255 * c(Math.min(4 * t - 0.5, -4 * t + 3.5)); out[i * 3 + 2] = 255 * c(Math.min(4 * t + 0.5, -4 * t + 2.5));
    }
    return out;
  })() : (() => {
    const stops = [[0, [0, 0, 131]], [0.12, [0, 30, 255]], [0.32, [0, 200, 255]], [0.5, [70, 255, 160]],
                   [0.66, [235, 255, 20]], [0.82, [255, 140, 0]], [1, [178, 0, 0]]];
    const out = new Uint8ClampedArray(256 * 3);
    for (let i = 0; i < 256; i++) {
      const u = i / 255;
      let k = 0;
      while (k < stops.length - 2 && u > stops[k + 1][0]) k++;
      const [u0, c0] = stops[k], [u1, c1] = stops[k + 1], f = (u - u0) / (u1 - u0);
      for (let j = 0; j < 3; j++) out[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * f;
    }
    return out;
  })();

  // ───────────────────────── small helpers ─────────────────────────
  const pad2 = (n) => String(n).padStart(2, "0");
  function clock(t, ms) {
    const d = new Date(T0 + t * 1000);
    const s = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
    return ms ? `${s}.${String(d.getUTCMilliseconds()).padStart(3, "0")}` : s;
  }
  // ── Save Data as CSV (Helios's PlottedCSV): the text helpers and a small zip writer ──
  const CSV_SUB = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ", "+": "₊", "-": "₋", "−": "₋" };
  const CSV_SUP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", i: "ⁱ", n: "ⁿ", "+": "⁺", "-": "⁻", "−": "⁻", "(": "⁽", ")": "⁾" };
  /** A figure label as plain text: "N_{i}" → "Nᵢ", "He^{++}" → "He⁺⁺"; a sub- or superscript with no Unicode form stays
   *  inline ("V_{e⊥}" → "Ve⊥"). */
  function plainText(str) {
    return String(str || "").replace(/([_^])\{([^}]*)\}/g, (m, k, body) => {
      const map = k === "_" ? CSV_SUB : CSV_SUP, chars = [...body];
      return chars.every(c => map[c]) ? chars.map(c => map[c]).join("") : body;
    });
  }
  /** C's %.7g, as Helios writes its CSV numbers; nan and ±inf as Swift prints them there. */
  function g7(v) {
    if (Number.isNaN(v)) return "nan";
    if (!isFinite(v)) return v > 0 ? "inf" : "-inf";
    if (v === 0) return Object.is(v, -0) ? "-0" : "0";
    const [m, ex] = v.toExponential(6).split("e"), e = +ex;
    const trim = (x) => (x.includes(".") ? x.replace(/0+$/, "").replace(/\.$/, "") : x);
    if (e < -4 || e >= 7) return `${trim(m)}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
    return trim(v.toFixed(Math.max(0, 6 - e)));
  }
  const csvField = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const isoMs = (t) => new Date(Math.round(T0 + t * 1000)).toISOString();   // yyyy-MM-ddTHH:mm:ss.SSSZ, Helios's time_utc
  let crcTable = null;
  function crc32(u8) {
    if (!crcTable) crcTable = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** Files [{ name, text }] as an uncompressed zip (UTF-8 names), a Blob. A browser cannot write a folder; the zip opens
   *  to the same folder Helios writes into Downloads. Made as Unix (3), with a file's mode: Terminal's unzip keeps
   *  UTF-8 names only from such a zip, and stopped at the first "Vₑ" in one made as DOS. */
  function zipBlob(files) {
    const enc = new TextEncoder(), parts = [], central = [], d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      const head = (sig, extra) => { const h = new DataView(new ArrayBuffer(extra)); h.setUint32(0, sig, true); return h; };
      const lh = head(0x04034b50, 30);
      lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, date, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true);
      parts.push(lh.buffer, name, data);
      const ch = head(0x02014b50, 46);
      ch.setUint16(4, (3 << 8) | 20, true); ch.setUint32(38, (0o100644 << 16) >>> 0, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(12, time, true); ch.setUint16(14, date, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      central.push(ch.buffer, name);
      off += 30 + name.length + data.length;
    }
    const size = central.reduce((s, x) => s + x.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end.buffer], { type: "application/zip" });
  }
  const unreadWords = (w) => (w.part ? "Part of ESA's warning file could not be read" : "ESA sent a warning file that could not be read");
  /** The archive's warnings for the data on show (hso-live.js peaceWarnings), each with its own time range and in ESA's
   *  words; the date is given where it is not `day`'s. Plain text, never HTML. */
  function warnText(list, day) {
    const at = (t, s) => { const d = isoMs(t); return `${d.slice(0, 10) === day ? "" : `${d.slice(0, 10)} `}${d.slice(11, s ? 19 : 16)}`; };
    return list.length ? "PEACE: " + list.map((w) => {
      if (w.unread) return `${unreadWords(w)}.`;
      const s = isoMs(w.from).slice(0, 16) === isoMs(w.to).slice(0, 16);   // within one minute: to the second
      return `ESA's warning for these data, ${at(w.from, s)}–${at(w.to, s)} UTC: ${w.text}${/[.!?]$/.test(w.text) ? "" : "."}`;
    }).join(" ") : "";
  }
  /** Helios's words for FPI's records without a moment: they are gaps in the figure, and would read as lost data. */
  function gapLine(m) {
    const part = (k, name) => (m && m[k] && m[k][0] ? [`${m[k][0]} of ${m[k][1]} ${name}`] : []), parts = [...part("des", "electron"), ...part("dis", "ion")];
    return parts.length ? `FPI's L2 file holds no moment for ${parts.join(" and ")} records here (it writes zeros there). They are gaps in N, V, T and P and in what is derived from them.` : "";
  }
  // Helios's caution beside J, and how this page makes it (hso-live.js current)
  const J_NOTES = ["J (FPI) = n e (Vᵢ − Vₑ) from one spacecraft: imperfect spacecraft-potential and photoelectron corrections can leave ~20 s (spin-period) oscillations in it comparable to real magnetopause currents (CMAD §4.5.7.4). Compare with the curlometer, in the app, before trusting a feature at that period.",
    "In burst, Vᵢ is interpolated from the 150 ms ion records to the 30 ms electron records. At the ends of a burst, and in longer holes of its ion records, the fast-survey ion records are used. There is no J across any other hole in the ion records."];
  /** At most `most` characters, cut between two words as in Helios, and inside a word of more than 60 characters. */
  function shorten(str, most) {
    const c = [...str], head = c.slice(0, most - 2).join("");
    if (c.length <= most) return str;
    const word = head.length - head.search(/\s\S*$/);
    return `${word > 60 || word > head.length ? head : head.slice(0, -word)} …`;
  }
  /** Values as Helios's tracker writes them. */
  function fmtVal(v) {
    const a = Math.abs(v);
    if (a >= 1e4) { const e = Math.floor(Math.log10(a)); return `${(v / 10 ** e).toFixed(1)}e${e}`; }
    return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3);
  }
  function span(s) {
    if (s < 90) return `${Math.round(s)} s`;
    if (s < 5400) return `${Math.round(s / 60)} min`;
    const h = Math.floor(s / 3600), m = Math.round((s - h * 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  function lower(a, x) {
    let lo = 0, hi = a.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; }
    return lo;
  }
  function nice(lo, hi, n) {
    const raw = (hi - lo) / Math.max(1, n), p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
    const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p, out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    return out;
  }
  const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
  function timeTicks(a, b, px) {
    const step = STEPS.find(s => (b - a) / s <= px / 78) || 86400, out = [], z = T0 / 1000;
    for (let v = Math.ceil((a + z) / step) * step - z; v <= b; v += step) out.push(v);   // on whole UTC multiples
    return { ticks: out, secs: step < 60 };
  }
  /** Text with _{sub} and ^{sup} runs, in the app's system font. */
  function rich(ctx, str, x, y, o = {}) {
    const size = o.size || 11, w8 = o.weight || 400, parts = [], re = /([_^])\{([^}]*)\}/g;
    let last = 0, m;
    while ((m = re.exec(str))) { if (m.index > last) parts.push([str.slice(last, m.index), 0]); parts.push([m[2], m[1] === "_" ? 1 : -1]); last = re.lastIndex; }
    if (last < str.length) parts.push([str.slice(last), 0]);
    const font = (k) => `${w8} ${k ? size * 0.74 : size}px ${o.mono ? MONO : SYS}`;
    let w = 0;
    for (const [t, k] of parts) { ctx.font = font(k); w += ctx.measureText(t).width; }
    if (o.measure) return w;
    let cx = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.fillStyle = o.color || INK;
    for (const [t, k] of parts) { ctx.font = font(k); ctx.fillText(t, cx, y + k * size * 0.3); cx += ctx.measureText(t).width; }
    return w;
  }
  function sizeCanvas(cv) {
    const dpr = cv.pxScale || Math.min(window.devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h, dpr };
  }

  // ───────────────────────── the data ─────────────────────────
  const BASE = "assets/data/hso/";
  const unpack = (buf, index) => {
    const out = {};
    for (const [key, a] of Object.entries(index)) {
      const [g, name] = key.split(".");
      const arr = a.dtype === "f4" ? new Float32Array(buf, a.offset, a.count) : new Uint8Array(buf, a.offset, a.count);
      (out[g] = out[g] || { cols: {} })[name] = arr;
      out[g].cols[name] = a.cols;
    }
    return out;
  };
  const fetchBuf = (f) => fetch(BASE + f).then(r => { if (!r.ok) throw new Error(f); return r.arrayBuffer(); });

  /** The manifest and the context (MMS1's orbit, OMNI); each probe's data loads when it is first needed. */
  async function load() {
    if (LIVE) { const r = await SRC.load(); return { m: r.m, ctx: r.ctx, craft: {}, get bytes() { return SRC.bytes; }, set bytes(v) {} }; }
    const m = await fetch(BASE + "manifest.json").then(r => r.json());
    const ctx = await fetchBuf(m.context.file);
    return { m, ctx: unpack(ctx, m.context.arrays), craft: {}, bytes: ctx.byteLength };
  }
  /** Each record set's cadence; a gap is a bit over three steps. A set whose time tags mark the MIDDLE of its records
   *  (S.mid: about how long one lasts, s; PEACE's and THEMIS's spins, SWEA's sweeps, Geotail LEP's and EPIC's records) also gets the time each record begins and ends (S.begin,
   *  S.end): the tag less and plus the half widths of the source's file (S.half, s). Where the file gives none it is half
   *  the spacing, or half of its nth part in a set that holds one spin of n (Helios's stampedAtSpinMiddle). Tags that mark
   *  the start (S.starts, with S.mid: THEMIS's GMOM) are where each record begins, and it lasts one spin. The widths
   *  are rounded, so two spins that meet to within a tenth of a spin share one edge. Every other set begins at its tags.
   *  A set with spectra also gets the time to which each record is painted (S.until): to where the next one begins. The last one,
   *  and one before a gap, ends with its own record: in a set that knows its ends at its own, and in every other set it is as long as the last spacing before it that is no
   *  gap, or the first one after it (Helios's `alone`, 2026-12-31; it was held to three spacings, 8 s at least, past the end of its data). A gap is longer than three of
   *  the spacings before it, and than 8 s. The first has no spacing before it: in such a set it takes the coarsest usual one, that at 90 % of them
   *  (Helios's capOfAll), in every other set S.dt. In a set of few records that can be the gap after it, which was painted over whole. So it takes no
   *  more than the longest spacing that is not a lone gap: one over three times as long as the spacing before it and the one after it. A slow mode's
   *  spacings stand beside each other and are none (THEMIS's full mode). Two records have one spacing, and the first is held to the second. The figure, the rows it keeps and its color range go by the same time, as in Helios (SpectrogramColumns).
   *  The spacing before the first record behind a gap is the gap, and three times that is no limit: a record alone between two gaps was painted to the next one. A slow mode of unknown length needs it so. Where the length of
   *  the records is known (S.lasts, s, one for all or one each; or its own ends), nothing is guessed: two records over one and a half lengths apart have a missing one between them, as in the lines (missed()), and the first ends with its own length. Until 2027-01-01
   *  up to three lengths, and 8 s, were painted over. So they still are in a set of unknown length.
   *  A source that can send one record of several (S.slow: THEMIS, PEACE, SWEA, TRACERS, DSP) has longer spacings with nothing missing. Inside such a mode the spacing before a record says so, and up to three of them are painted over, as before. The first of it, and one behind a gap, is
   *  carried on where the same spacing comes again: beside it, or elsewhere twice in a row where it is that of such a mode, 16 records and more, or where it comes often. So is the only spacing of 16 to 180 records at the very start or end of a set, which can be a mode
   *  that the window cuts, and, up to three records and 8 s, the first and the last one of a set and the one in front of such a mode. Two or three records say nothing of it, and are as before. The Mac app has a table of each source's length (SpectrogramRecords,
   *  docs/SPECTROGRAM-RECORDS.md, 2027-01-01). */
  function cadence(S) {
    const t = S.t, st = [];
    for (let i = 1; i < t.length; i += Math.max(1, Math.floor(t.length / 500))) st.push(t[i] - t[i - 1]);
    st.sort((p, q) => p - q);
    S.dt = st[st.length >> 1] || 1;          // 1 s for a record set with nothing in the window
    S.gap = 3.2 * S.dt;
    if (S.mid) {
      const one = t.length > 1 ? S.dt / Math.max(1, Math.round(S.dt / S.mid)) : S.mid;
      const w = (k, i) => { const h = S.half && S.half[k][i]; return h > 0 ? h : one / 2; };
      S.begin = Float64Array.from(S.t, (t, i) => (S.starts ? t : t - w(0, i))); S.end = Float64Array.from(S.t, (t, i) => t + (S.starts ? one : w(1, i)));
      for (let i = 1; i < t.length; i++) if (S.begin[i] - S.end[i - 1] < 0.1 * one) S.begin[i] = S.end[i - 1] = (S.begin[i] + S.end[i - 1]) / 2;
    }
    if (!S.spec) return;
    const tt = S.begin || t, last = t.length - 1, step = Float64Array.from({ length: Math.max(0, last) }, (_, i) => tt[i + 1] - tt[i]);
    let usual = S.dt;
    if (last > 0) {
      const beside = (i) => Math.max(i > 0 ? step[i - 1] : 0, i + 1 < last ? step[i + 1] : 0);
      if (S.begin) usual = step.slice().sort()[Math.min(Math.floor(last * 0.9), last - 1)];
      if (last > 1) usual = Math.min(usual, step.reduce((m, s, i) => (s > m && s <= 3 * beside(i) ? s : m), 0));
    }
    const long = S.end ? (i) => S.end[i] - S.begin[i] : !S.lasts ? null : S.lasts.length ? (i) => S.lasts[i] : () => S.lasts;
    const unknown = (i) => Math.max(3 * (i > 0 ? step[i - 1] : usual), 8);
    // whether a longer spacing is how the source sends its records and no gap: the same one comes again (two gaps of one length are no mode: elsewhere it has to stand twice in a row)
    const same = (i, k) => k >= 0 && k < last && Math.abs(step[k] - step[i]) <= 0.01 * step[i], times = (q, s) => lower(q, 1.01 * s) - lower(q, 0.99 * s);
    let all = null, pairs = null;
    const comes = (i) => {
      if (same(i, i - 1) || same(i, i + 1)) return true;
      all = all || step.slice().sort(); pairs = pairs || step.filter((_, k) => same(k, k - 1)).sort();
      return (step[i] > 16 * long(i) && times(pairs, step[i]) > 0) || times(all, step[i]) >= Math.max(20, last / 10);
    };
    // a set that begins or ends in such a mode can hold one spacing of it, and nobody can tell that from a gap
    const atAnEnd = (i, own) => step[i] > 16 * long(i) && step[i] < 180 * long(i) && (i === last - 1 || (i === 0 && step[1] > own));
    const reaches = (i, follows) => {                        // follows: the record before reaches this one
      if (!long || (S.slow && last < 3)) return step[i] <= unknown(i);
      const one = long(i), before = follows ? step[i - 1] : 0;
      if (!missed(step[i], one, long(i + 1))) return true;
      if (!S.slow) return false;
      const own = Math.max(3.01 * one, 8), most = Math.max(3 * before, own);
      if (missed(before, one, one)) return step[i] <= most;  // inside a slower mode
      if (step[i] > most) return !before && (comes(i) || atAnEnd(i, own));
      return comes(i) || i === 0 || i === last - 1 || (missed(step[i + 1], one, one) && comes(i + 1));   // a short one: a slower mode's, or the one in front of a slower mode
    };
    const near = []; for (let i = 0; i < last; i++) near.push(reaches(i, i > 0 && near[i - 1]));
    const joined = (i) => i >= 0 && i < last && near[i];
    let own = null; for (let i = 0; i < last && own === null; i++) if (joined(i)) own = step[i];   // (before the first of them: the first one after)
    // one record of many is sent (THEMIS's full mode, every 32nd spin): before a gap, and last of all, it stands for as many as the one before it, as in Helios
    const many = (i) => S.slow && joined(i - 1) && step[i - 1] > 16 * long(i);
    S.until = new Float64Array(t.length);
    for (let i = 0; i <= last; i++) { if (joined(i)) { S.until[i] = tt[i + 1]; own = step[i]; } else S.until[i] = many(i) ? tt[i] + step[i - 1] : S.end ? S.end[i] : tt[i] + (long ? long(i) : own === null ? unknown(i) : Math.min(own, unknown(i))); }
  }
  /** Energy-bin edges (log10 eV) for each energy table of the given record sets, and the axis they span. */
  function edges(list) {
    let lo = 9, hi = -9;
    for (const S of list) {
      const n2 = S.cols.etab, k = S.etab.length / n2;
      S.edges = [];
      for (let j = 0; j < k; j++) {
        const le = Array.from(S.etab.subarray(j * n2, j * n2 + n2), Math.log10), ed = [le[0] - (le[1] - le[0]) / 2];
        for (let i = 0; i < n2 - 1; i++) ed.push((le[i] + le[i + 1]) / 2);
        ed.push(le[n2 - 1] + (le[n2 - 1] - le[n2 - 2]) / 2);
        const nr = S.etabN ? S.etabN[j] : n2;               // the table's real channels (THEMIS and PEACE pad their short sweeps)
        // a short sweep's top channel ends half its own step above it, not at the middle of the way to the padding
        if (nr < n2 && nr > 1) { ed[nr] = le[nr - 1] + (le[nr - 1] - le[nr - 2]) / 2; for (let i = nr + 1; i <= n2; i++) ed[i] = Math.max(ed[i], ed[nr]); }
        S.edges.push(ed);
        lo = Math.min(lo, le[0]); hi = Math.max(hi, le[nr - 1]);
      }
    }
    return [lo, hi];
  }
  async function loadCraft(D, n) {
    if (D.craft[n]) return D.craft[n];
    if (LIVE) {                                             // survey, and burst within SRC.burstHalf of the moment
      const C = Object.assign({ segs: { fgm: [], dis: [], des: [] }, erange: {} }, await SRC.craft(n)), told = () => window.dispatchEvent(new CustomEvent("hso-burst", { detail: n }));
      const burstIn = (bu) => {                              // the burst data, when they arrive: segments, ranges, a redraw
        if (!bu) return;                                     // (what did not come is said in the window: W.note)
        C.bu = Object.assign(bu, C.extraBu || {});
        for (const ds of ["fgm", "dis", "des"]) {
          const B = bu[ds], t = B.t, out = [];
          cadence(B); const own = B.lasts || B.dt;           // (how long a record is: the usual spacing is more where many are missing)
          if (t.length) {
            let st = t[0];
            for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > Math.max(1, B.gap)) { out.push([st, t[i - 1] + own]); st = t[i]; }
            out.push([st, t[t.length - 1] + own]);
          }
          C.segs[ds] = out;
        }
        for (const [k, sg] of Object.entries(C.burstSegs || {})) C.segs[k] = sg;   // on-demand burst sets (EDP) fetched earlier
        C.erange.dis = edges([C.sv.dis, bu.dis]); C.erange.des = edges([C.sv.des, bu.des]);
        if (D.n === n) D.bu = bu;
        told();
      };
      for (const ds of ["fgm", "dis", "des"]) cadence(C.sv[ds]);
      C.erange.dis = edges([C.sv.dis]); C.erange.des = edges([C.sv.des]);
      // where the probe was in burst and fast survey, from CDAWeb's file lists: the coverage bar's rows
      if (C.cover) C.cover.then((c) => { C.coverage = c; told(); }, () => {});
      if (C.burst) C.burst.then(burstIn, () => {});
      return (D.craft[n] = C);
    }
    const e = D.m.craft[n], bufs = await Promise.all([e.survey.file, e.burst.file].map(fetchBuf));
    const C = { sv: unpack(bufs[0], e.survey.arrays), bu: unpack(bufs[1], e.burst.arrays), kind: "mms" };
    D.bytes += bufs[0].byteLength + bufs[1].byteLength;
    for (const [S, lasts] of [[C.sv.dis, 4.5], [C.sv.des, 4.5], [C.bu.dis, 0.15], [C.bu.des, 0.03]]) Object.assign(S, { lasts, lift: true });   // (FPI's records, as in the live window)
    for (const L of [C.sv, C.bu]) for (const ds of ["fgm", "dis", "des"]) cadence(L[ds]);
    // where each instrument has burst data
    C.segs = {};
    for (const ds of ["fgm", "dis", "des"]) {
      const B = C.bu[ds], t = B.t, own = B.lasts || B.dt, out = [];
      let s = t[0];
      for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > Math.max(1, B.gap)) { out.push([s, t[i - 1] + own]); s = t[i]; }
      out.push([s, t[t.length - 1] + own]);
      C.segs[ds] = out;
    }
    C.erange = { dis: edges([C.sv.dis, C.bu.dis]), des: edges([C.sv.des, C.bu.des]) };
    D.craft[n] = C;
    return C;
  }
  /** THEMIS-A or Cluster 4 (prepare_hso_missions.py): survey data only, in the shape loadCraft gives MMS. */
  let missionsIndex = null;
  /** A data window's loading card (the start-up screen's, app-page.js loadingCard): each fetch begun since the window
   *  asked, its archive's answer as it comes, and a bar. Live only; elsewhere the one line. Returns a stop function.
   *  mineToo: fetches of its own that began before; since: from when on its requests are, for the word on an archive that has said nothing for QUIET. */
  const QUIET = 10e3;
  function fetchCard(box, name, mineToo = null, since = Date.now()) {
    if (!SRC || SRC.taskSeq == null) { box.textContent = `Loading ${name}…`; return () => {}; }
    const seq0 = SRC.taskSeq, esc_ = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const mark = { loading: '<i class="ld-spin" aria-hidden="true"></i>', ok: '<i class="ld-ok" aria-hidden="true">✓</i>', none: '<i class="ld-none" aria-hidden="true">–</i>', error: '<i class="ld-err" aria-hidden="true">✕</i>', short: '<i class="ld-short" aria-hidden="true">!</i>' };
    const said = { loading: "fetching", ok: "done", none: "no data", error: "failed", short: "incomplete" };
    const foot = () => { const q = SRC.unheard ? SRC.unheard(QUIET, since) : []; return `${q.length ? `${q.length > 1 ? `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]} have` : `${q[0]} has`} not answered yet. ` : ""}The figure will open once the necessary data is loaded.`; };
    const draw = (all) => {
      const mine = all.filter(([k, , q, , view]) => (q > seq0 && !view) || (mineToo && mineToo.test(k))), done = mine.filter(([, v]) => v !== "loading").length;
      box.innerHTML = `<span class="ld-card light"><b class="ld-h">Fetching ${esc_(name)}</b>`
        + `<span class="ld-sub">${mine.length ? `Requesting data from the following sources: ${done} out of ${mine.length} fetched` : "Asking the archives for this window's data."}</span>`
        + `<span class="ld-bar"><u style="width:${mine.length ? (100 * done / mine.length).toFixed(0) : 4}%"></u></span>`
        + (mine.length ? `<ul>${mine.map(([k, v, , note]) => `<li class="${esc_(v)}">${mark[v] || ""}<span>${esc_(k)}</span><em>${esc_(note || said[v] || "")}</em></li>`).join("")}</ul>` : "")
        + `<span class="ld-foot">${esc_(foot())}</span></span>`;
    };
    const on = (e) => draw(e.detail.tasks);
    draw(SRC.tasks());
    window.addEventListener("hso-live", on);
    const tick = setInterval(() => { const f = box.querySelector(".ld-foot"), s = foot(); if (f && f.textContent !== s) f.textContent = s; }, 1000);   // (nothing else tells it that nothing came)
    return () => { window.removeEventListener("hso-live", on); clearInterval(tick); };
  }
  async function loadMission(D, key) {
    if (D.craft[key]) return D.craft[key];
    if (LIVE) {
      const C = Object.assign({ segs: {}, erange: {} }, await SRC.mission(key));
      const settle = (ds) => { cadence(C.sv[ds]); C.segs[ds] = []; if (C.sv[ds].etab) C.erange[ds] = edges([C.sv[ds]]); };
      for (const ds of Object.keys(C.sv)) settle(ds);
      for (const z of Object.values(C.zeros || {})) for (const S of Object.values(z.sets)) cadence(S);
      // record sets from a slow archive (C.due names them until then) join the craft when they land; its open windows take their rows back
      const take = (sets) => {
        for (const ds of Object.keys(sets || {})) { C.sv[ds] = sets[ds]; settle(ds); }
        window.dispatchEvent(new CustomEvent("hso-late", { detail: key }));   // (a warning, or that nothing came, changes what the window says)
      };
      const wait = (p) => {                                  // a step can name the next: { esp, later }
        C.later = p || null;
        if (!p) { C.due = []; return; }
        p.then((x) => { const { later, says, ...sets } = x || {}; Object.assign(C, says); wait(later); take(sets); }, () => wait(null));   // (says: what the window says from now on)
      };
      wait(C.later);
      return (D.craft[key] = C);
    }
    missionsIndex = missionsIndex || await fetch(BASE + "missions.json").then(r => r.json());
    const e = missionsIndex[key], buf = await fetchBuf(e.survey.file);
    const C = { sv: unpack(buf, e.survey.arrays), bu: null, segs: {}, erange: {}, kind: key, label: e.label, notes: e.notes };
    D.bytes += buf.byteLength;
    if (key === "tha") for (const S of [C.sv.dis, C.sv.des]) Object.assign(S, { mid: 3, slow: true });   // ESA's tags: the center of a spin, as in the live window (hso-live.js themis)
    if (key === "c4") Object.assign(C.sv.esp, { mid: 4.1, slow: true });   // PEACE's too: the package has CSA's time_tags as they are (hso-live.js peaceSpectra)
    for (const ds of Object.keys(C.sv)) { cadence(C.sv[ds]); C.segs[ds] = []; if (C.sv[ds].etab) C.erange[ds] = edges([C.sv[ds]]); }
    D.craft[key] = C;
    return C;
  }
  /** Point the drawing at one probe's data. */
  function useCraft(D, n) {
    const C = D.craft[n];
    Object.assign(D, { n, sv: C.sv, bu: C.bu, segs: C.segs, erange: C.erange });
  }

  // the electron distributions (prepare_hso_vdf.py): MMS2 and MMS3, 13:07:01.0–03.5 UT
  let vdfIndex = null;
  const vdfCache = {};
  async function loadVDF(n) {
    vdfIndex = vdfIndex || await fetch(BASE + "vdf.json").then(r => r.json());
    const P = vdfIndex.probes[n];
    if (!P) return null;
    if (vdfCache[n]) return vdfCache[n];
    const buf = await fetchBuf(P.file), N = P.n;
    let o = 0;
    const take = (cnt, T) => { const a = new T(buf, o, cnt); o += a.byteLength; return a; };
    vdfCache[n] = { n, t: P.t, E: take(N * 32, Float32Array), PHI: take(N * 32, Float32Array), B: take(N * 3, Float32Array),
                    V: take(N * 3, Float32Array), Q: take(N, Float32Array), D: take(N * 16384, Uint8Array),
                    lo: P.log10[0], hi: P.log10[1], crescent: P.crescent, dbcsToGSE: P.dbcs_to_gse };
    return vdfCache[n];
  }

  /** The records of one instrument in [a, b]: survey between the burst segments, burst inside them. A set that knows when
   *  its records begin starts with the one that began before a: it can be held far into the span (THEMIS's full mode). */
  function runs(D, ds, a, b, burst) {
    const S = D.sv[ds], B = D.bu && D.bu[ds], out = [];
    if (!S) return out;
    let cur = a;
    const first = () => { const i = lower(S.t, a - S.dt); return S.begin ? Math.min(i, Math.max(0, lower(S.begin, a) - 1)) : i; };
    if (burst && B) for (const [s, e] of D.segs[ds] || []) {
      if (e <= a || s >= b) continue;
      if (s > cur) out.push([S, cur === a ? first() : lower(S.t, cur), lower(S.t, s)]);
      out.push([B, lower(B.t, Math.max(s, a) - B.dt), lower(B.t, Math.min(e, b) + B.dt)]);
      cur = e;
    }
    if (cur < b) out.push([S, cur === a ? first() : lower(S.t, cur), lower(S.t, b + S.dt)]);
    return out;
  }
  /** The record of one instrument at t (burst where there is some), or null in a gap. */
  function recordAt(D, ds, t, burst = true) {
    const inB = burst && D.bu && (D.segs[ds] || []).some(([s, e]) => t >= s && t <= e), L = inB ? D.bu : D.sv, S = L[ds];
    if (!S) return null;
    let i = lower(S.t, t);
    if (i >= S.t.length) i = S.t.length - 1;
    else if (i > 0 && t - S.t[i - 1] < S.t[i] - t) i--;
    return Math.abs(S.t[i] - t) <= Math.max(S.dt * 1.5, 0.5) ? [S, i] : null;
  }

  /** Whether a record of FPI's is missing in the `dt` s between two others that last `one` and `two` s (S.lasts): they are over one and a half records apart, of the longer ones where burst meets
   *  fast survey (Helios's IonRecords.holes). The stitch leaves 4.7 s there at most, of 6.75 allowed. */
  const missed = (dt, one, two) => dt > 1.5 * Math.max(one, two) + 1.2e-6;
  /** The record that a line shows at t. Where a record of FPI's is missing nothing was measured: one beside the hole is read from half its own length away, or from a pixel [s], so that one
   *  alone can be pointed at in a wide window (Helios's RecordHole.read). rr: the records drawn. */
  function shownAt(D, ds, t, rr, pixel) {
    let p = null, q = null;                                  // the last record at or before t, and the first one after it: { S, i, t }
    rr.forEach(([S, i0, i1], m) => {
      if (!S.lift) return;
      const from = m ? Math.max(0, i0) : 0, to = m < rr.length - 1 ? Math.min(S.t.length, i1) : S.t.length, k = clamp(lower(S.t, t + 1e-9), from, to);
      if (k > from && (!p || S.t[k - 1] > p.t)) p = { S, i: k - 1, t: S.t[k - 1] };
      if (k < to && (!q || S.t[k] < q.t)) q = { S, i: k, t: S.t[k] };
    });
    if (!p || !q || !missed(q.t - p.t, p.S.lasts, q.S.lasts)) return recordAt(D, ds, t);
    const a = t - p.t, b = q.t - t, near = (d, S) => d <= Math.max(S.lasts / 2, pixel), r = near(a, p.S) && (a <= b || !near(b, q.S)) ? p : near(b, q.S) ? q : null;
    return r && [r.S, r.i];
  }

  // ───────────────────────── drawing a series ─────────────────────────
  /** An accessor over one record set: col(name, c)(L) → (i) → the value, or null where the set lacks it. */
  const col = (name, c) => (L) => { const v = L[name]; if (!v) return null; const st = L.cols[name]; return (i) => v[i * st + c]; };
  function extent(rr, acc, lo, hi, a = -Infinity, b = Infinity) {
    for (const [L, i0, i1] of rr) {
      const f = acc(L);
      if (!f) continue;
      for (let i = Math.max(0, i0); i < Math.min(L.t.length, i1); i++) {
        if (L.t[i] < a || L.t[i] > b) continue;
        const y = f(i);
        if (y < lo) lo = y; if (y > hi) hi = y;
      }
    }
    return [lo, hi];
  }
  /** A value-colored line (MMSStackPlot's banded lines): a polyline whose segments take the band of their higher
   *  end, bridged over gaps as Helios draws them, 1.7 px wide. */
  function strokeBands(ctx, R, a, b, rr, acc, yOf, bands) {
    const kx = R.w / (b - a), col = (v) => { let c = bands[0][1]; for (const [m, h] of bands) if (v >= m) c = h; return c; };
    ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
    ctx.lineWidth = 1.7; ctx.lineCap = "round"; ctx.lineJoin = "round";
    let px = null, cur = null;
    for (const [L, i0, i1] of rr) {
      const f = acc(L);
      if (!f) continue;
      for (let i = Math.max(0, i0 - 1); i < Math.min(L.t.length, i1 + 1); i++) {
        const v = f(i), Y = yOf(v);
        if (!isFinite(Y)) continue;
        const X = R.x + (L.t[i] - a) * kx;
        if (px) {
          const c = col(Math.max(px[2], v));
          if (c !== cur) { if (cur) ctx.stroke(); ctx.strokeStyle = cur = c; ctx.beginPath(); ctx.moveTo(px[0], px[1]); }
          ctx.lineTo(X, Y);
        }
        px = [X, Y, v];
      }
    }
    if (cur) ctx.stroke();
    ctx.restore();
  }
  /** Where a line breaks (Helios's MMSStackPlot.drawLine): only where the spacing exceeds max(3 × the median of the last five
   *  spacings, 60 s); a non-finite sample (fill) is skipped and the line bridged over it. isGap(t), then note(t). A removed outlier breaks it too (stroke()). */
  function breaks() {
    // (the same rule without an allocation per sample: no spacing under 60 s is a gap, so the median of the last five is
    // only worked out for the rare longer one)
    let prev = -Infinity, nd = 0;
    const d5 = new Float64Array(5), s5 = new Float64Array(5);
    const isGap = (t) => {
      if (prev === -Infinity) return true;
      const dt = t - prev;
      if (!(dt > 60)) return false;
      const m = Math.min(nd, 5);
      if (!m) return false;                                  // no spacing yet: the median is this one, and dt > 3 dt never holds
      for (let i = 0; i < m; i++) { const v = d5[i]; let j = i - 1; while (j >= 0 && s5[j] > v) { s5[j + 1] = s5[j]; j--; } s5[j + 1] = v; }
      return dt > 3 * s5[m >> 1];
    };
    return { isGap, note: (t) => { if (prev > -Infinity) { d5[nd % 5] = t - prev; nd++; } prev = t; } };
  }
  /** An OMNI line that has minutes of both versions in the window: HRO2's as any line, and in HRO_GRAY, a little wider, each
   *  stretch with an end from HRO (js/omni.js). A minute a sample, so nothing is thinned. */
  const HRO_GRAY = "#95a5a6", HRO_INK = "#5f6b6d";             // the panels' second gray (Helios's 0x95A5A6); a gray that can be read, for its name
  function strokeVersions(ctx, R, a, b, rr, acc, yOf, line, width) {
    const kx = R.w / (b - a), runs2 = { HRO: [], HRO2: [] };
    for (const [L, i0, i1] of rr) {
      const f = acc(L), B = breaks();
      let last = null;
      if (f) for (let i = Math.max(0, i0); i < Math.min(L.t.length, i1); i++) {
        const y = yOf(f(i)), t = L.t[i];
        if (!isFinite(y)) continue;
        const cut = B.isGap(t), at = [R.x + (t - a) * kx, y, L.from(line.name, i)];
        B.note(t);
        if (last && !cut) runs2[at[2] === "HRO" || last[2] === "HRO" ? "HRO" : "HRO2"].push(last, at);
        last = at;
      }
    }
    ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip(); ctx.lineJoin = ctx.lineCap = "round";
    for (const [k, color, w] of [["HRO", line.over ? hexA(line.color, 0.45) : HRO_GRAY, 1.5 * width], ["HRO2", line.color, width]]) {
      const q = runs2[k];
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath();
      for (let i = 0; i < q.length; i += 2) { if (!i || q[i] !== q[i - 1]) ctx.moveTo(q[i][0], q[i][1]); ctx.lineTo(q[i + 1][0], q[i + 1][1]); }
      ctx.stroke();
    }
    ctx.restore();
  }
  function stroke(ctx, R, a, b, rr, acc, yOf, color, width, shift) {
    // Dense data are drawn as each column's first, min, max and last sample, one column per DEVICE pixel: per CSS
    // pixel, a saved figure (3 device pixels a point, 1.8-pixel lines) showed white between the columns, every trace
    // looking hollow (user report, 2026-11-14).
    const kx = R.w / (b - a), px = Math.max(1, Math.abs(ctx.getTransform().a) || 1);
    ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
    ctx.strokeStyle = color; ctx.lineWidth = width || 1.1; ctx.lineJoin = "round"; ctx.beginPath();
    // A set that lifts (FPI) has the pen up where a record is missing, as in Helios (TraceLine.path with IonRecords.holes): nothing is drawn across it. Every record is asked, before any
    // is thinned out, so a long window has the same holes as a short one. A record without a moment is a missing one, and so is a removed outlier (the owner, 2027-01-01; until then the line ran across it). A line of other records has the pen up at a removed outlier too (f.cut). A record alone is a
    // dot, two points across where its neighbors are over three points away; closer ones, and the few that lie within the line's width, are as wide as the line, or many of them would be a thick one.
    const w = width || 1.1, r = w / 0.9, alone = [];
    let pen = false, n = 0, fx = 0, rx = 0, ry = 0, dots = false, before = Infinity, had = NaN, long = 0, seen = -Infinity, took = false;
    const up = (after = Infinity) => {
      if (pen && (dots || Math.min(before, after) < Infinity)) {   // (beside a removed outlier the time to it is known, at any other break of such a line it is not)
        if (n === 1 && Math.min(before, after) * kx > 3 * r) alone.push([rx, ry]);
        else if (rx - fx < w) { const c = (fx + rx - w) / 2; ctx.moveTo(c, ry); ctx.lineTo(c + w, ry); }
      }
      pen = false; n = 0; before = after;
    };
    /** The seconds without a record before record i of L, 0 where none is missing. (By the tags themselves: V⊥ is drawn at the middle of its records, which moves survey and burst by other times.) */
    const hole = (L, i) => { const dt = L.t[i] - had, lost = missed(dt, long, L.lasts); had = L.t[i]; long = L.lasts; return lost ? dt : 0; };
    const { isGap, note } = breaks();
    /** The seconds without a value before record i, whose value is y, where the pen has to be up, or 0. */
    const empty = (f, L, i, y) => {
      if (f.lift) return isFinite(y) ? hole(L, i) : 0;
      if (!f.cut) return 0;
      if (f.cut(i)) took = true;
      if (!isFinite(yOf(y))) return 0;
      const dt = took ? L.t[i] - seen : 0;
      seen = L.t[i]; took = false;
      return dt;
    };
    for (const [L, i0, i1] of rr) {
      const f = acc(L);
      if (!f) continue;
      dots = !!f.lift;
      const t0 = L.t, sh = shift ? shift(L) : 0, t = sh ? { length: t0.length } : t0, j0 = Math.max(0, i0), j1 = Math.min(t0.length, i1);
      if (sh) for (let i = j0; i < j1; i++) t[i] = t0[i] + sh;
      if (j1 - j0 < R.w * px * 3) {
        for (let i = j0; i < j1; i++) {
          const y0 = f(i), gone = empty(f, L, i, y0);
          if (gone) up(gone);
          if (!isFinite(yOf(y0))) continue;                  // not placeable (fill, ≤ 0 on a log row): bridged
          if (!gone && isGap(t[i])) up();
          note(t[i]);
          const X = R.x + (t[i] - a) * kx, Y = yOf(y0);
          if (pen) ctx.lineTo(X, Y); else { ctx.moveTo(X, Y); pen = true; fx = X; }
          n++; rx = X; ry = Y;
        }
      } else {                                              // more samples than pixels: each column's first, min, max, last
        let c = null, fy = 0, mn = 0, mx = 0, ly = 0;
        const flush = () => {
          if (c === null) return;
          const X = R.x + (c + 0.5) / px;
          if (pen) ctx.lineTo(X, yOf(fy)); else { ctx.moveTo(X, yOf(fy)); pen = true; fx = X; }
          ctx.lineTo(X, yOf(mn)); ctx.lineTo(X, yOf(mx)); ctx.lineTo(X, yOf(ly));
          rx = X; ry = yOf(ly);
          c = null;
        };
        for (let i = j0; i < j1; i++) {
          const y = f(i), ti = t[i], gone = empty(f, L, i, y);
          if (gone) { flush(); up(gone); }
          if (!isFinite(yOf(y))) continue;
          if (!gone && isGap(ti)) { flush(); up(); }
          note(ti); n++;
          const cc = Math.floor((ti - a) * kx * px);
          if (cc !== c) { flush(); c = cc; fy = mn = mx = ly = y; }
          else { if (y < mn) mn = y; if (y > mx) mx = y; ly = y; }
        }
        flush();
      }
    }
    up(); ctx.stroke();
    if (alone.length) { ctx.fillStyle = color; ctx.beginPath(); for (const [x, y] of alone) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 2 * Math.PI); } ctx.fill(); }
    ctx.restore();
  }
  /** Sorted, disjoint [a, b] lists: the parts of A inside B, and the parts of A outside it. */
  function ivIntersect(A, B) {
    const out = [];
    for (const [a0, a1] of A) for (const [b0, b1] of B) { const s = Math.max(a0, b0), e = Math.min(a1, b1); if (e > s) out.push([s, e]); }
    return out;
  }
  function ivSubtract(A, B) {
    const out = [];
    for (const [a0, a1] of A) {
      let cur = a0;
      for (const [b0, b1] of B) { if (b1 <= cur || b0 >= a1) continue; if (b0 > cur) out.push([cur, b0]); cur = Math.max(cur, b1); }
      if (cur < a1) out.push([cur, a1]);
    }
    return out;
  }
  /** Helios's BurstHatch: burst the window holds or knows of but does not draw at burst resolution. */
  function burstHatch(ctx, x, y, w, h) {
    if (!(w > 0)) return;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = "rgba(41,168,61,0.22)"; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#29a83d"; ctx.lineWidth = 0.9; ctx.beginPath();
    for (let X = x - h; X < x + w; X += 2.6) { ctx.moveTo(X, y + h); ctx.lineTo(X + h, y); }
    ctx.stroke(); ctx.restore();
  }
  const scratch = document.createElement("canvas");
  /** Where a set's samples run, broken at spacings over 15 s (Helios's Fast bar). */
  function fastSegs(S) {
    if (!S || !S.t.length) return [];
    if (S._fast) return S._fast;
    const t = S.t, out = [];
    let st = t[0];
    for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > 15) { out.push([st, t[i - 1]]); st = t[i]; }
    out.push([st, t[t.length - 1]]);
    return (S._fast = out);
  }
  /** Live: the spectrogram's color range as Helios sets it (MMSStackPlot.specRange): the 2–99.5th percentile of the
   *  flux in the window (≤ 600 columns sampled), out to whole decades, at least 3 and at most 7 of them; a fixed
   *  fallback (10³–10⁷ ions, 10⁴–10⁹ electrons) when fewer than 30 values: for Geotail's LEP counts and EPIC ions, where one record has no more, the decades
   *  that hold over 99 % of their values above zero on the kept days (2,677 and 915 records). The demo keeps its fixed ranges. */
  function specRange(D, ds, rangeKey, a, b, burst) {
    const store = (D.sv[ds] && D.sv[ds].store) || (D.m.spectra[rangeKey] || D.m.spectra.dis).log10;
    if (!LIVE) return store;
    // the records in the window, survey and burst merged in time order, then ONE stride over them all (≤ 600 columns);
    // of a set that knows when its records begin, those painted in the window, wherever their tags are
    const recs = [];
    for (const [S, i0, i1] of runs(D, ds, a, b, burst)) for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) if (S.begin ? S.begin[i] < b && S.until[i] > a : S.t[i] >= a && S.t[i] <= b) recs.push([S, i]);
    const q = [], step = Math.max(1, Math.floor(recs.length / 600));
    for (let k = 0; k < recs.length; k += step) {
      const [S, i] = recs[k], nc = S.cols.spec;
      for (let j = 0; j < nc; j++) {
        if (S.specLog) { const l = S.specLog[i * nc + j]; if (isFinite(l)) q.push(l); }   // full precision where kept
        else { const v = S.spec[i * nc + j]; if (v > 1) q.push(store[0] + (v - 1) / 254 * (store[1] - store[0])); }
      }
    }
    if (q.length <= 30) return ({ dis: [3, 7], hpH: [3, 7], hpHepp: [2, 6], hpHep: [1, 5], hpO: [1, 5], epsd: [-16, -8], radio: [1, 6], counts: [0, 5], epi: [-3, 4] })[ds === "epi" ? ds : rangeKey] || [4, 9];
    q.sort((x, y) => x - y);
    const lg = (l) => l;
    const hi = Math.ceil(lg(q[Math.floor(q.length * 0.995)]) - 1e-9);
    let lo = Math.floor(lg(q[Math.floor(q.length * 0.02)]) + 1e-9);
    if (hi - lo < 3) lo = hi - 3;
    if (hi - lo > 7) lo = hi - 7;
    return [lo, hi];
  }
  /** Where FPI's burst meets fast survey, or burst meets burst: the time from the end of the last record drawn before it to the first one after it, as [from, to, whether a record is missing there, the last record as [S, i]]. The lines go by the same records
   *  (runs()) and the same test, so the picture is white where they stop. Where none is missing it has no gap: the survey record that began in the burst is drawn there, or else the last one is carried on. */
  function seams(D, ds) {
    const S = D.sv[ds], B = D.bu && D.bu[ds], out = [];
    if (!B || !S.lift || !B.lift) return out;
    const meet = (p, L, i) => { if (p) { const [A, k] = p, from = A.t[k] + A.lasts, to = L.t[i]; if (to > from) out.push([from, to, missed(to - A.t[k], A.lasts, L.lasts), p]); } };
    let p = null, cur = -Infinity;
    for (const [s, e] of D.segs[ds] || []) {
      const i0 = lower(S.t, cur), i1 = lower(S.t, s);
      if (i1 > i0) { meet(p, S, i0); p = [S, i1 - 1]; }
      meet(p, B, lower(B.t, s)); p = [B, lower(B.t, e) - 1]; cur = e;
    }
    const i = lower(S.t, cur);
    if (i < S.t.length) meet(p, S, i);
    return out;
  }
  function spectrogram(ctx, R, a, b, D, ds, burst, dpr, win) {
    const W = Math.max(1, Math.round(R.w * dpr)), H = Math.max(1, Math.round(R.h * dpr));
    // live: each 8-bit flux re-read on the window's own color range (specRange)
    const store = win ? (D.sv[ds] && D.sv[ds].store) || D.m.spectra[ds === "des" || ds === "esp" ? "des" : "dis"].log10 : null;
    const cmap = win ? Uint16Array.from({ length: 256 }, (_, v) => v === 0 ? 0 : Math.round(clamp(((store[0] + (v - 1) / 254 * (store[1] - store[0])) - win[0]) / (win[1] - win[0]), 0, 1) * 255) * 3) : null;
    const img = new ImageData(W, H), px = new Uint32Array(img.data.buffer), [elo, ehi] = D.erange[ds], maps = new Map();
    const col32 = new Uint32Array(256).fill(0xffffffff);     // code → ABGR (little-endian RGBA); 0, no data, white
    for (let v = 1; v < 256; v++) { const c = cmap ? cmap[v] : Math.round((v - 1) * 255 / 254) * 3; col32[v] = (0xff000000 | (LUT[c + 2] << 16) | (LUT[c + 1] << 8) | LUT[c]) >>> 0; }
    const rows = (L, k) => {
      const key = (L === D.bu ? "b" : "s") + k;
      let m = maps.get(key);
      if (m) return m;
      const ed = L[ds].edges[k], n = ed.length - 1;
      m = new Int16Array(H);
      for (let y = 0; y < H; y++) {
        const le = ehi - (y + 0.5) / H * (ehi - elo);
        let j = 0;
        while (j < n - 1 && le >= ed[j + 1]) j++;
        m[y] = le < ed[0] || le > ed[n] ? -1 : j;          // outside this record's own table: blank (Helios ownEdges)
      }
      maps.set(key, m);
      return m;
    };
    const segs = burst && D.bu ? D.segs[ds] || [] : [], meets = burst ? seams(D, ds) : [];
    let si = 0, mi = 0, lit = false;
    R.filled = false;                                      // whether an empty cell of a sample in the range was drawn with the value before it: the README says so (table())
    const colMax = new Uint8Array(H), chan = [], seen = [], used = [];
    for (let x = 0; x < W; x++) {
      const t = a + (x + 0.5) / W * (b - a);
      while (si < segs.length && segs[si][1] < t) si++;
      let S = (si < segs.length && segs[si][0] <= t ? D.bu : D.sv)[ds], i = lower(S.begin || S.t, t + 1e-6) - 1;   // the record whose accumulation covers t
      let ok = i >= 0 && t <= S.until[i];                    // it is carried into a gap no further than this (cadence)
      while (mi < meets.length && meets[mi][1] <= t) mi++;
      if (mi < meets.length && t > meets[mi][0] && (meets[mi][2] || !ok)) { ok = !meets[mi][2]; [S, i] = meets[mi][3]; }
      const L = S === D.sv[ds] ? D.sv : D.bu, tt = S.begin || S.t, nc = S.cols.spec;   // tt: when each record begins
      // live, as Helios (MMSStackPlot.drawSpectrogram): where more records than pixels, each channel's MAX over the
      // records in the pixel column, so a narrow high-flux structure survives being zoomed out
      let many = false;
      if (win) {
        const ta = a + x / W * (b - a), tb = a + (x + 1) / W * (b - a), k0 = lower(tt, ta), k1 = lower(tt, tb);
        if (k1 - k0 >= 2) {
          // the maximum per channel for each energy table in the column first (records × channels), then onto the rows:
          // the same picture as going record by record down every row, at a fraction of the work in burst
          many = true; colMax.fill(0); used.length = 0;
          const sp = S.spec, ei = S.eidx;
          for (let k = k0; k < k1; k++) {
            const e = ei[k];
            let cm = chan[e];
            if (!cm || cm.length < nc) cm = chan[e] = new Uint8Array(nc);
            if (seen[e] !== x + 1) { seen[e] = x + 1; cm.fill(0); used.push(e); }
            const bk = k * nc;
            for (let c = 0; c < nc; c++) { const v = sp[bk + c]; if (v > cm[c]) cm[c] = v; }
          }
          for (const e of used) {
            const rk = rows(L, e), cm = chan[e];
            for (let y = 0; y < H; y++) { const j = rk[y]; if (j >= 0 && cm[j] > colMax[y]) colMax[y] = cm[j]; }
          }
        }
      }
      // a record between two gaps, narrower than a column and between the middles of two of them, is drawn in the second one (Helios paints every column that a record touches)
      const lone = !ok && !many && !lit && i >= 0 && tt[i] > t - (b - a) / W;
      lit = ok || many; ok = ok || lone;
      const rm = ok ? rows(L, S.eidx[i]) : null, base = i * nc;
      // an isolated empty cell takes the value before it: never in a sample whose energies are not known (S.tabled), nor from a sample on another
      // energy table, whose channels are other energies, nor across a gap, from a sample that is not itself carried on to this one (Helios's holdRow)
      const fill = S.fillGaps && i > 0 && i + 1 < tt.length && S.until[i - 1] >= tt[i] && (!S.tabled || S.tabled[i]) && S.eidx[i - 1] === S.eidx[i] && S.eidx[i + 1] === S.eidx[i], spc = S.spec;
      for (let y = 0, o = x; y < H; y++, o += W) {            // one 32-bit write a pixel, its color looked up once per code
        const j = ok ? rm[y] : -1;
        let q = many ? colMax[y] : j < 0 ? 0 : spc[base + j];
        if (!q && fill && j >= 0 && spc[(i + 1) * nc + j] && (q = spc[(i - 1) * nc + j]) && S.t[i] >= a && S.t[i] <= b) R.filled = true;   // an isolated empty cell
        px[o] = col32[q];
      }
    }
    scratch.width = W; scratch.height = H;
    scratch.getContext("2d").putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(scratch, R.x, R.y, R.w, R.h);
    ctx.imageSmoothingEnabled = true;
  }
  function colorbar(ctx, x, y, w, h, range, unit) {
    for (let i = 0; i < h; i++) {
      const c = Math.round((1 - i / h) * 255) * 3;
      ctx.fillStyle = `rgb(${LUT[c]},${LUT[c + 1]},${LUT[c + 2]})`;
      ctx.fillRect(x, y + i, w, 1.2);
    }
    ctx.strokeStyle = RULE; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    const [lo, hi] = range, every = hi - lo > 3 ? 2 : 1;
    for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) {
      if ((e - Math.ceil(lo)) % every) continue;
      const yy = y + h - (e - lo) / (hi - lo) * h;
      if (yy < y + 4 || yy > y + h - 4) continue;
      rich(ctx, `10^{${e}}`, x + w + 3, yy, { size: 9.5, color: INK2 });
    }
    if (unit) { ctx.save(); ctx.translate(x + w + 30, y + h / 2); ctx.rotate(-Math.PI / 2); rich(ctx, unit, 0, 0, { size: 8, align: "center", color: INK2 }); ctx.restore(); }
  }
  function energyAxis(ctx, R, range) {
    const [lo, hi] = range;
    for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) {
      const y = R.y + R.h - (e - lo) / (hi - lo) * R.h;
      if (y < R.y + 5 || y > R.y + R.h - 3) continue;
      ctx.fillStyle = INK; ctx.fillRect(R.x - 4, Math.round(y), 4, 1);
      rich(ctx, String(10 ** e), R.x - 6, y, { size: 10, align: "right", color: INK2 });
    }
  }

  // ── The figure as Helios's StackFigure draws and prints it (MMSStackPlot.swift): a white ground, a black frame round
  //    each subplot, ticks inside the frames, numbers at 8 points and names at 9, in black. `u` is one of Helios's
  //    unscaled points: a saved figure's type is 1.5× the screen's (cfg.fs) while its frames, traces and tick marks
  //    keep their weight, so there u is 1/1.5. ──
  const H_RED = "#d92921", H_GREEN = "#29a83d";
  /** A tick's number as Helios writes it (tickLabel): the decimals its step needs. */
  const tickText = (v, step) => (Math.abs(v) < 1e-9 ? "0" : v.toFixed(step > 0 ? clamp(Math.ceil(-Math.log10(step) - 1e-9), 0, 6) : 0));
  /** Round tick values (Helios's niceTicks): about n of them on a 1-2-5 step, eight at most; a range that falls just
   *  inside one coarse step would keep a single tick, so the step comes down until there are two. */
  function niceTicksH(lo, hi, n) {
    const range = hi - lo;
    if (!(range > 0)) return [lo];
    const raw = range / n, mag = 10 ** Math.floor(Math.log10(raw)), norm = raw / mag;
    let step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const at = (st) => { const out = []; for (let k = Math.ceil(lo / st - 1e-9); k * st <= hi + st * 1e-9 && out.length < 8; k++) out.push(k === 0 ? 0 : k * st); return out; };
    let out = at(step);
    for (let i = 0; i < 3 && out.length < 2; i++) { const m = 10 ** Math.floor(Math.log10(step) + 1e-9), k = Math.round(step / m); step = k >= 5 ? 2 * m : k >= 2 ? m : 0.5 * m; out = at(step); }
    return out;
  }
  /** A number beside the left axis: right-aligned, and hung inside its own row where the tick is at the row's edge. */
  function axisNumber(ctx, str, R, y, u, size = 8) {
    const yy = y - R.y < 4 ? y + size * 0.55 : R.y + R.h - y < 4 ? y - size * 0.55 : y;
    rich(ctx, str, R.x - 4 * u, yy, { size, align: "right", color: "#000" });
  }
  /** A spectrogram's energy axis: a tick inside the frame at each decade, numbered where there is room. */
  function energyAxisH(ctx, R, range, u) {
    const [lo, hi] = range;
    let last = -Infinity;
    for (let e = Math.floor(hi); e >= Math.ceil(lo); e--) {
      const y = R.y + R.h - (e - lo) / (hi - lo) * R.h;
      ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(R.x, y - 0.4 * u, 3 * u, 0.8 * u);
      if (y - last < 10) continue;
      axisNumber(ctx, e >= 0 ? String(10 ** e) : (10 ** e).toFixed(-e), R, y, u); last = y;
    }
  }
  function cbarUnit(ctx, unit, x, y) { ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 2); rich(ctx, unit, 0, 0, { size: 7, align: "center", color: "#000" }); ctx.restore(); }
  /** A spectrogram's color bar: the row's height, 8 points past the frame, its decades numbered, its unit beyond. */
  function colorbarH(ctx, R, range, unit, u) {
    const x = R.x + R.w + 8, w = 8, [lo, hi] = range;
    for (let i = 0; i < 40; i++) { const c = Math.round(i / 39 * 255) * 3; ctx.fillStyle = `rgb(${LUT[c]},${LUT[c + 1]},${LUT[c + 2]})`; ctx.fillRect(x, R.y + R.h - (i + 1) / 40 * R.h, w, R.h / 40 + 0.6); }
    ctx.strokeStyle = "#000"; ctx.lineWidth = 0.5 * u; ctx.strokeRect(x, R.y, w, R.h);
    const step = Math.max(hi - lo > 3 ? 2 : 1, Math.ceil(10 / (R.h / Math.max(hi - lo, 1e-9))));
    for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) {
      if (((e % step) + step) % step) continue;
      rich(ctx, `10^{${e}}`, x + w + 3, clamp(R.y + R.h - (e - lo) / (hi - lo) * R.h, R.y + 4, R.y + R.h - 4), { size: 7.5, color: "#000" });
    }
    if (unit) cbarUnit(ctx, unit, R.x + R.w + 44, R.y + R.h / 2);
  }
  /** Time ticks on round instants (Helios's timeTicks): the smallest step whose labels keep a label and a half apart
   *  at this width, and the minor ticks that divide it. */
  const LADDER = [[0.01, 5], [0.02, 4], [0.05, 5], [0.1, 5], [0.2, 4], [0.5, 5], [1, 5], [5, 5], [10, 5], [15, 3], [30, 6], [60, 6], [300, 5], [600, 5], [900, 3], [1800, 6],
                  [3600, 6], [10800, 6], [21600, 6], [43200, 6], [86400, 4]];
  function heliosTicks(a, b, plotW) {
    const dur = Math.max(b - a, 0.01), multi = dur > 86400, z = T0 / 1000;
    const minPx = (st) => (multi ? 5 : st < 1 ? 9 + (st >= 0.1 - 1e-9 ? 1 : 2) : st < 60 ? 8 : 5) * 5.4 + 12;
    const [step, minors] = LADDER.find(([st]) => plotW / (dur / st) >= minPx(st)) || LADDER[LADDER.length - 1];
    const major = [], minor = [], s0 = a + z, s1 = b + z, eps = Math.min(1e-6, step * 1e-3), sub = step / minors;
    for (let k = Math.floor(s0 / step); k * step <= s1 + eps; k++) {
      const t = k * step;
      if (t >= s0 - eps) major.push(t - z);
      for (let j = 1; j < minors; j++) { const m = t + sub * j; if (m >= s0 - eps && m <= s1 + eps) minor.push(m - z); }
    }
    return { major, minor, step, multi };
  }
  /** A major tick's label: HH:MM, HH:MM:SS under a minute's step, tenths or hundredths under a second's. */
  function tickClock(t, step) {
    const d = new Date(Math.round(T0 + t * 1000)), hms = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
    if (step >= 60) return hms.slice(0, 5);
    if (step >= 1) return hms;
    const dec = step >= 0.1 - 1e-9 ? 1 : 2;
    return `${hms}.${String(d.getUTCMilliseconds()).padStart(3, "0").slice(0, dec)}`;
  }

  // ───────────────────────── the data panel ─────────────────────────
  // The subplots, as Helios names and orders them (MMSPanels.swift). A line is a vector component (vec, which MVAB turns
  // into L, M, N), a scalar, or derived from its record set; `avail: false` lists a subplot the demo has no data for.
  const Vc = (ds, name, c, color, label) => ({ ds, name, c, color, label, vec: true });
  const Sc = (ds, name, c, color, label) => ({ ds, name, c, color, label });
  /** A line colored by its value (Helios's ExtraChart.ColorBand): each segment the band of its higher end. */
  const banded = (line, bands) => Object.assign(line, { bands });
  const KP_BANDS = [[0, "#2e9e4f"], [4, "#d9a400"], [5, "#e8720c"], [7, "#d11a1a"]];
  const MACH_BANDS = [[0, "#1f4fd8"], [2, "#3e8fe0"], [4, "#6fb6c8"], [6, "#d9a400"], [9, "#e8720c"], [14, "#d11a1a"]];
  const XYZ = (ds, name) => [Vc(ds, name, 0, COL.x, "X"), Vc(ds, name, 1, COL.y, "Y"), Vc(ds, name, 2, COL.z, "Z")];
  const QE = 1.602176634e-4;                              // e × (cm⁻³ → m⁻³) × (km/s → m/s) × (A → µA) over m² … per n·v
  const derive = (ds, color, label, fn) => ({ ds, color, label, derive: fn });
  /** Pressure in nPa: n kT for a species (T as (T∥ + 2T⊥)/3), B²/2μ₀ for the field. */
  const pSpecies = (L) => (L.n && L.tpar ? (i) => QE * L.n[i] * (L.tpar[i] + 2 * L.tperp[i]) / 3 : null);
  const pField = (L) => { const b = L.b, st = L.cols.b; return b ? (i) => 3.979e-4 * b[i * st + 3] ** 2 : null; };
  /** J along and across B (Helios getJparallel): c = 0–2 the J∥ or J⊥ vector's component, c = 3 the signed J·B̂;
   *  B the mean over each DES record's accumulation. */
  const jAlong = (perp, c) => (L, P) => {
    const F = P.fgmFor(L), J = P.jFor(L), dt = L.dt || 0.03;
    if (!F || !J) return null;
    return (i) => {
      const b = meanIn(F, "b", L.t[i], L.t[i] + dt, 2);
      if (!b) return NaN;
      const m = Math.hypot(b[0], b[1], b[2]);
      if (!(m > 0)) return NaN;
      const j = [J(i, 0), J(i, 1), J(i, 2)], par = (j[0] * b[0] + j[1] * b[1] + j[2] * b[2]) / m;
      if (c === 3) return par;
      return perp ? j[c] - par * b[c] / m : par * b[c] / m;
    };
  };
  /** Pᵢ + Pₑ (+ P_B) on the ion grid (Helios summedOverAccumulation): each DIS record plus the mean Pₑ (DES by its
   *  accumulation's middle) and P_B over that record's own accumulation; no point where either is missing. */
  const pSum = (withB) => (L, P) => {
    const pi = pSpecies(L), E = P.set(L, "des"), F = P.fgmFor(L) || P.set(L, "fgm"), pe = E && pSpecies(E), pb = F && pField(F);
    if (!pi || !pe || (withB && !pb)) return null;
    const step = L.dt || 4.5, hE = (E.dt || 0) / 2;
    const meanOver = (O, f, t0, t1, sh) => { let s = 0, m = 0; for (let k = lower(O.t, t0 - sh); k < O.t.length && O.t[k] + sh < t1; k++) { const v = f(k); if (isFinite(v)) { s += v; m++; } } return m ? s / m : NaN; };
    return (i) => {
      const t0 = L.t[i], nx = i + 1 < L.t.length ? L.t[i + 1] - t0 : step, t1 = t0 + (nx > 0 ? Math.min(nx, 1.5 * step) : step);
      let v = pi(i) + meanOver(E, pe, t0, t1, hE);
      if (withB) v += meanOver(F, pb, t0, t1, 0);
      return v;
    };
  };
  // E′, J·E′ and the frozen-in comparisons (Helios's DerivedVariables): each computed at the velocity's records, with E
  // and B from the same tier (survey or burst) at the nearest sample. (V×B in mV/m = V [km/s] × B [nT] × 10⁻³.)
  const nearestK = (O, t, tol) => {
    if (!O || !O.t.length) return -1;
    let k = lower(O.t, t);
    if (k >= O.t.length) k = O.t.length - 1;
    if (k > 0 && t - O.t[k - 1] < O.t[k] - t) k--;
    return Math.abs(O.t[k] - t) <= tol ? k : -1;
  };
  const v3 = (O, name, k) => { const a = O[name], st = O.cols[name]; return [a[k * st], a[k * st + 1], a[k * st + 2]]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  /** The mean of a vector set over [t0, t1], or the nearest sample within tol where none falls inside. */
  const meanIn = (O, name, t0, t1, tol) => {
    let k = lower(O.t, t0), s0 = 0, s1 = 0, s2 = 0, m = 0;
    const a = O[name], st = O.cols[name];
    for (; k < O.t.length && O.t[k] <= t1; k++) { const x = a[k * st], y = a[k * st + 1], z = a[k * st + 2]; if (isFinite(x) && isFinite(y) && isFinite(z)) { s0 += x; s1 += y; s2 += z; m++; } }
    if (m) return [s0 / m, s1 / m, s2 / m];
    const j = nearestK(O, (t0 + t1) / 2, tol);
    return j < 0 ? null : v3(O, name, j);
  };
  /** At each velocity record: { e, b, v } (GSE), E and B averaged over the record's own accumulation (Helios: a
   *  point sample aliased the upper-hybrid waves into J·E′). e is null where there is no E. */
  const fieldsAt = (L, P, needE = true) => {
    const E = P.set(L, "efiN") || P.set(L, "efi"), F = P.set(L, "fgm"), V = P.vel(L), dt = L.dt || 4.5;
    if ((needE && !E) || !F || !V) return null;
    return (i) => {
      const t = L.t[i], b = meanIn(F, "b", t, t + dt, 2), e = E ? meanIn(E, "e", t, t + dt, 2) : null;
      return !b || (needE && !e) ? null : { e, b, v: [V(i, 0), V(i, 1), V(i, 2)] };
    };
  };
  /** E′ = E + V×B, component c, in mV/m. */
  const ePrime = (c) => (L, P) => { const f = fieldsAt(L, P); return f && ((i) => { const q = f(i); return q ? q.e[c] + 1e-3 * cross(q.v, q.b)[c] : NaN; }); };
  /** −V×B, component c, in mV/m. */
  const minusVxB = (c) => (L, P) => { const f = fieldsAt(L, P, false); return f && ((i) => { const q = f(i); return q ? -1e-3 * cross(q.v, q.b)[c] : NaN; }); };   // needs no E
  /** J·E′ (E′ in the electron frame), nW/m³: J [µA/m²] × E [mV/m]. */
  const jDotEp = (L, P) => {
    const f = fieldsAt(L, P), J = P.jFor(L);
    return f && J && ((i) => { const q = f(i); if (!q) return NaN; const vb = cross(q.v, q.b); return [0, 1, 2].reduce((s, c) => s + J(i, c) * (q.e[c] + 1e-3 * vb[c]), 0); });
  };
  /** The E×B drift, component c, km/s (E mV/m, B nT): 10³ E×B / B², B interpolated linearly to E's times (Helios). */
  const exb = (c) => (L, P) => {
    const F = P.set(L, "fgm");
    if (!F) return null;
    return (i) => {
      const t = L.t[i];
      let k = lower(F.t, t);
      if (k <= 0 || k >= F.t.length || F.t[k] - F.t[k - 1] > 4) return NaN;
      const f = (t - F.t[k - 1]) / (F.t[k] - F.t[k - 1]), b0 = v3(F, "b", k - 1), b1 = v3(F, "b", k), b = [0, 1, 2].map(j => b0[j] + (b1[j] - b0[j]) * f);
      const e = v3(L, "e", i), b2 = b[0] ** 2 + b[1] ** 2 + b[2] ** 2;
      return b2 > 0 ? 1e3 * cross(e, b)[c] / b2 : NaN;
    };
  };
  /** V⊥, component c, with B averaged over the record's accumulation. */
  const vPerp = (c) => (L, P) => {
    const f = fieldsAt(L, P, false);
    return f && ((i) => { const q = f(i); if (!q) return NaN; const b = q.b, m = Math.hypot(...b) || 1, v = q.v, par = (v[0] * b[0] + v[1] * b[1] + v[2] * b[2]) / m; return v[c] - par * b[c] / m; });
  };
  const midStamp = (L) => (L.dt || 0) / 2;                  // drawn at the middle of each accumulation (Helios FrozenIn)
  const HP_COL = { H: "#000000", Hep: "#008000", Hepp: "#d90d0d", O: "#001af2" }, HP_LAB = { H: "H^{+}", Hepp: "He^{++}", Hep: "He^{+}", O: "O^{+}" };
  const hpSpec = (k, name) => ({ title: `Spectrogram  ${name}`, label: `HPCA ${HP_LAB[k]}`, short: HP_LAB[k], unit: "(eV)", w: 1, spec: `hp${k}`, range: `hp${k}`, lazy: `hp${k}` });
  const hpVel = (k, name) => ({ title: `Velocity  V(${name})`, label: `V ${HP_LAB[k]}`, unit: "(km/s)", w: 0.9, zero: true, lazy: "hpcaMom", lines: XYZ("hpm", `v${k}`) });
  // in Helios's order, H⁺ He⁺ He⁺⁺ O⁺ (the moments set keeps H⁺ He⁺⁺ He⁺ O⁺ columns)
  const four = (name, f) => [["H", 0], ["Hep", 2], ["Hepp", 1], ["O", 3]].map(([k, j]) => f(k, j));
  /** A derived vector component that turns with the LMN frame: mk(cc) makes component cc's line; under LMN the
   *  three are combined along the frame's row c, as the stored vectors are. */
  const rotd = (line, c, mk, lmnLabel = null) => Object.assign(line, { c, rot: mk, lmnLabel });
  const fz = (sp, c) => ({ title: `E vs −V${sp === "des" ? "ₑ" : "ᵢ"}×B  · ${"xyz"[c]}`, label: `E_{${"xyz"[c]}}`, unit: "(mV/m)", w: 0.8, zero: true, lazy: "edp",
                          comp: c, lines: [Object.assign(Vc("efi", "e", c, COL.mag, `E_{${"xyz"[c]}}`), { lmnLabel: (k) => `E_{${k}}` }),
                                           Object.assign(rotd(derive(sp, COL.z, `−V_{${sp === "des" ? "e" : "i"}}×B`, minusVxB(c)), c, minusVxB, () => `−V_{${sp === "des" ? "e" : "i"}}×B`), { shift: midStamp })] });
  const FLUX_COL = ["#001af2", "#d90d0d", "#008000", "#ff9900", "#7f33b3", "#008c8c"];   // Helios's fluxPalette, in order
  const KINDS = {
    b: { title: "B — magnetic field", label: "B", unit: "(nT)", w: 1.25, zero: true, lines: [Sc("fgm", "b", 3, COL.mag, "|B|"), ...XYZ("fgm", "b")] },
    ionSpec: { title: "Ion spectrogram", label: "Ions", unit: "(eV)", w: 1, spec: "dis", range: "dis" },
    elecSpec: { title: "Electron spectrogram", label: "Electrons", short: "Elec.", unit: "(eV)", w: 1, spec: "des", range: "des" },
    n: { title: "Density  Nᵢ / Nₑ", label: "N", unit: "(cm⁻³)", w: 0.9, floor: 0, lines: [Sc("dis", "n", 0, COL.ni, "N_{i}"), Sc("des", "n", 0, COL.ne, "N_{e}")] },
    ti: { title: "Ion temperature", label: "T_{i}", unit: "(eV)", w: 0.9, floor: 0, lines: [Sc("dis", "tperp", 0, COL.perp, "T_{i⊥}"), Sc("dis", "tpar", 0, COL.par, "T_{i∥}")] },
    te: { title: "Electron temperature", label: "T_{e}", unit: "(eV)", w: 0.9, floor: 0, lines: [Sc("des", "tperp", 0, COL.perp, "T_{e⊥}"), Sc("des", "tpar", 0, COL.par, "T_{e∥}")] },
    tanis: { title: "T anisotropy  T∥/T⊥ − 1", label: "T_{∥}/T_{⊥} − 1", unit: "", w: 0.8, zero: true,
             lines: [derive("dis", COL.ni, "A_{i}", (L) => (L.tpar ? (i) => L.tpar[i] / L.tperp[i] - 1 : null)),
                     derive("des", COL.ne, "A_{e}", (L) => (L.tpar ? (i) => L.tpar[i] / L.tperp[i] - 1 : null))] },
    p: { title: "Pressure  Pᵢ / Pₑ / Pᵢ+Pₑ / P_B / P_tot", label: "P", unit: "(nPa)", w: 0.9,
         lines: [derive("dis", COL.ni, "P_{i}", pSpecies), derive("des", COL.ne, "P_{e}", pSpecies), derive("dis", COL.y, "P_{i}+P_{e}", pSum(false)),
                 derive("fgm", COL.mag, "P_{B}", pField), derive("dis", COL.z, "P_{tot}", pSum(true))] },
    vi: { title: "Ion velocity  Vᵢ", label: "V_{i}", unit: "(km/s)", w: 1, zero: true, lines: XYZ("dis", "v") },
    ve: { title: "Electron velocity  Vₑ", label: "V_{e}", unit: "(km/s)", w: 1, zero: true, lines: XYZ("des", "v") },
    jfpi: { title: "Current  J (FPI)", label: "J_{FPI}", unit: "(µA/m²)", w: 1, zero: true, lines: XYZ("des", "j") },
    jpar: { title: "J∥  (parallel current)", label: "J_{∥}", unit: "(µA/m²)", w: 0.8, zero: true,
            lines: [...[0, 1, 2].map(c => rotd(derive("des", [COL.x, COL.y, COL.z][c], "XYZ"[c], jAlong(false, c)), c, (cc) => jAlong(false, cc))), derive("des", COL.mag, "J_{∥}·B̂", jAlong(false, 3))] },
    jperp: { title: "J⊥  (perpendicular current)", label: "J_{⊥}", unit: "(µA/m²)", w: 0.8, zero: true,
             lines: [0, 1, 2].map(c => rotd(derive("des", [COL.x, COL.y, COL.z][c], "XYZ"[c], jAlong(true, c)), c, (cc) => jAlong(true, cc))) },
    e: { title: "E — electric field", label: "E", unit: "(mV/m)", w: 1, zero: true, lazy: "edp", lines: XYZ("efi", "e") },
    pot: { title: "Spacecraft potential", label: "V_{sc}", unit: "(V)", w: 0.7, lazy: "edp", lines: [Sc("pot", "v", 0, COL.x, "V_{sc}")] },
    epsd: { title: "E-field spectrogram (DSP, omni)", label: "DSP E", unit: "(Hz)", w: 1, spec: "epsd", range: "epsd", lazy: "dsp", cbar: "(V/m)²/Hz" },
    epE: { title: "E′ = E + Vₑ×B  (electron frame)", label: "E′_{e}", unit: "(mV/m)", w: 0.9, zero: true, lazy: "edp",
           lines: [0, 1, 2].map(c => rotd(derive("des", [COL.x, COL.y, COL.z][c], "XYZ"[c], ePrime(c)), c, ePrime)) },
    epI: { title: "E′ = E + Vᵢ×B  (ion frame)", label: "E′_{i}", unit: "(mV/m)", w: 0.9, zero: true, lazy: "edp",
           lines: [0, 1, 2].map(c => rotd(derive("dis", [COL.x, COL.y, COL.z][c], "XYZ"[c], ePrime(c)), c, ePrime)) },
    jdotE: { title: "J·E′ — dissipation", label: "J·E′", unit: "(nW/m³)", w: 0.8, zero: true, lazy: "edp", lines: [derive("des", COL.mag, "J·E′", jDotEp)] },
    fzEx: fz("des", 0), fzEy: fz("des", 1), fzEz: fz("des", 2), fzIx: fz("dis", 0), fzIy: fz("dis", 1), fzIz: fz("dis", 2),
    exbX: null, exbY: null, exbZ: null,
    hpH: hpSpec("H", "H⁺"), hpHepp: hpSpec("Hepp", "He⁺⁺"), hpHep: hpSpec("Hep", "He⁺"), hpO: hpSpec("O", "O⁺"),
    hpN: { title: "Densities  H⁺ He⁺ He⁺⁺ O⁺", label: "N HPCA", unit: "(cm⁻³)", w: 0.9, log: true, lazy: "hpcaMom", lines: four("n", (k, j) => Sc("hpm", "n", j, HP_COL[k], HP_LAB[k])) },
    hpVH: hpVel("H", "H⁺"), hpVHepp: hpVel("Hepp", "He⁺⁺"), hpVHep: hpVel("Hep", "He⁺"), hpVO: hpVel("O", "O⁺"),
    hpV: { title: "Bulk speeds  |V| by species", label: "|V| HPCA", unit: "(km/s)", w: 0.9, lazy: "hpcaMom", lines: four("V", (k, j) => Sc("hpm", "speed", j, HP_COL[k], HP_LAB[k])) },
    hpT: { title: "Temperatures by species", label: "T HPCA", unit: "(eV)", w: 0.9, log: true, lazy: "hpcaMom", lines: four("T", (k, j) => Sc("hpm", "T", j, HP_COL[k], HP_LAB[k])) },
    hpP: { title: "Pressures by species", label: "P HPCA", unit: "(nPa)", w: 0.9, log: true, lazy: "hpcaMom",
           lines: four("P", (k, j) => derive("hpm", HP_COL[k], HP_LAB[k], (L) => (L.n && L.T ? (i) => QE * L.n[i * 4 + j] * L.T[i * 4 + j] : null))) },
    // the OMNI window (Helios's OmniPanel.rows) and the L1 monitors' plasma
    omBt: { title: "IMF |B|", label: "|B|", unit: "(nT)", w: 0.8, floor: 0, lines: [Sc("omni", "bt", 0, COL.mag, "|B|")] },
    omBz: { title: "IMF Bz (GSM)", label: "B_{z}", unit: "(nT)", w: 0.8, zero: true, lines: [Sc("omni", "bz", 0, COL.mag, "B_{z} GSM")] },
    omBy: { title: "IMF By (GSM)", label: "B_{y}", unit: "(nT)", w: 0.8, zero: true, lines: [Sc("omni", "by", 0, COL.mag, "B_{y} GSM")] },
    omBx: { title: "IMF Bx (GSE)", label: "B_{x}", unit: "(nT)", w: 0.8, zero: true, lines: [Sc("omni", "bx", 0, COL.mag, "B_{x} GSE")] },
    omV: { title: "Flow speed", label: "V", unit: "(km/s)", w: 0.8, lines: [Sc("omni", "v", 0, COL.mag, "V")] },
    omNp: { title: "Proton density", label: "N_{p}", unit: "(cm⁻³)", w: 0.8, lines: [Sc("omni", "np", 0, COL.mag, "N_{p}")] },
    omT: { title: "Proton temperature", label: "T_{p}", unit: "(K)", w: 0.8, log: true, lines: [Sc("omni", "tp", 0, COL.mag, "T_{p}")] },
    omP: { title: "Dynamic pressure", label: "P_{dyn}", unit: "(nPa)", w: 0.8, floor: 0, lines: [Sc("omni", "pdyn", 0, COL.mag, "P_{dyn}")] },
    omEy: { title: "Ey = −V Bz", label: "E_{y}", unit: "(mV/m)", w: 0.8, zero: true, lines: [Sc("omni", "ey", 0, COL.mag, "E_{y}")] },
    omBeta: { title: "Plasma β", label: "β", unit: "", w: 0.8, log: true, lines: [Sc("omni", "beta", 0, COL.mag, "β")] },
    omMa: { title: "Alfvén Mach number", label: "M_{A}", unit: "", w: 0.8, floor: 0, lines: [Sc("omni", "ma", 0, COL.mag, "M_{A}")] },
    omMms: { title: "Magnetosonic Mach number", label: "M_{ms}", unit: "", w: 0.8, floor: 0, lines: [Sc("omni", "mms", 0, COL.mag, "M_{ms}")] },
    omR0: { title: "Magnetopause R₀ (Shue 1998)", label: "R_{0}", unit: "(R_{E})", w: 0.8, lines: [Sc("omni", "r0", 0, COL.mag, "R_{0}")] },
    omSymh: { title: "SYM-H", label: "SYM-H", unit: "(nT)", w: 0.8, zero: true, lines: [Sc("omni", "symh", 0, COL.mag, "SYM-H")] },
    omAe: { title: "AE", label: "AE", unit: "(nT)", w: 0.8, floor: 0, lines: [Sc("omni", "ae", 0, COL.mag, "AE")] },
    omPcn: { title: "PC index (north)", label: "PCN", unit: "", w: 0.8, zero: true, lines: [Sc("omni", "pcn", 0, COL.mag, "PCN")] },
    // the Earth click's Geomagnetic indices window (GeoIndicesPanelView.indicesSeries): Mach and Kp value-colored as
    // Helios bands them, the Mach axis on the 1st–99th percentile in view (M = 1 kept), AE blue and AL red
    giMach: { title: "Mach  ·  M_A", label: "Mach", unit: "M_{A}", w: 0.8, pct: true, guides: [[1, "#1f4fd8", "sub-Alfvénic (M = 1)"]],
              lines: [banded(Sc("giMa", "v", 0, INK, "M_{A}"), MACH_BANDS)] },
    giMach2: { title: "Mach  ·  M_A / M_ms", label: "Mach", unit: "M_{A} / M_{ms}", w: 0.8, pct: true, guides: [[1, "#1f4fd8", "sub-Alfvénic (M = 1)"]],
               lines: [banded(Sc("giMa", "v", 0, INK, "M_{A}"), MACH_BANDS), banded(Sc("giMms", "v", 0, INK, "M_{ms}"), MACH_BANDS)] },
    giKp: { title: "Kp", label: "Kp", unit: "", w: 0.8, lines: [banded(Sc("giKp", "v", 0, INK, "Kp"), KP_BANDS)] },
    giAeal: { title: "AE / AL  ·  nT", label: "AE / AL", unit: "(nT)", w: 0.8, lines: [Sc("giAe", "v", 0, COL.x, "AE"), Sc("giAl", "v", 0, COL.z, "AL")] },
    giAu: { title: "AU  ·  nT", label: "AU", unit: "(nT)", w: 0.8, lines: [Sc("giAu", "v", 0, COL.x, "AU")] },
    giSymh: { title: "SYM-H  ·  nT", label: "SYM-H", unit: "(nT)", w: 0.8, lines: [Sc("giSymh", "v", 0, COL.x, "SYM-H")] },
    giDst: { title: "Dst  ·  nT", label: "Dst", unit: "(nT)", w: 0.8, lines: [Sc("giDst", "v", 0, COL.x, "Dst")] },
    swSpeed: { title: "Flow speed", label: "Flow speed", unit: "(km/s)", w: 0.9, lines: [Sc("dis", "speed", 0, COL.x, "V")] },
    swT: { title: "Proton T", label: "Proton T", unit: "(eV)", w: 0.9, log: true, lines: [Sc("dis", "tp", 0, COL.x, "T")] },
    // GOES (Helios's GOES window): integral particle fluxes and the X-ray flux, each line set by the source (relabel)
    gP: { title: "Protons > E", label: "p^{+} > E", unit: "(cm⁻²s⁻¹sr⁻¹)", w: 1, log: true, lines: [] },
    gE: { title: "Electrons > E", label: "e^{−} > E", unit: "(cm⁻²s⁻¹sr⁻¹)", w: 0.9, log: true, lines: [] },
    // SWPC's differential fluxes (SEISS SGPS protons, MPS-HI electrons): the last 7 days only, as in Helios
    gDP: { title: "Protons (diff.)", label: "p^{+} diff.", unit: "(cm⁻²s⁻¹sr⁻¹keV⁻¹)", w: 1, log: true, lines: [] },
    gDE: { title: "Electrons (diff.)", label: "e^{−} diff.", unit: "(cm⁻²s⁻¹sr⁻¹keV⁻¹)", w: 1, log: true, lines: [] },
    gX: { title: "X-rays (XRS)", label: "X-rays (XRS)", unit: "(W/m²)", w: 0.9, log: true, yRange: [-9, -3],
          guides: [[-6, "#008000", "C"], [-5, "#ff9900", "M"], [-4, "#d90d0d", "X"]],
          lines: [Sc("gxrs", "f", 0, COL.x, "1–8 Å"), Sc("gxrs", "f", 1, COL.z, "0.5–4 Å")] },
    comp: { title: "CIS composition  O⁺ / He⁺ / He⁺⁺", label: "CIS comp.", unit: "(cm⁻³)", w: 0.9, log: true,
            lines: [Sc("cmpO", "v", 0, COL.x, "O^{+}"), Sc("cmpHe1", "v", 0, COL.z, "He^{+}"), Sc("cmpHe2", "v", 0, COL.y, "He^{++}")] },
    // MAVEN (Helios's fetchMAVEN): its own rows, titled as Helios titles them, and the in-situ key parameters it adds on request
    mvTi: { title: "SWIA Tᵢ", label: "SWIA T_{i}", unit: "(eV)", w: 0.9, log: true, lines: [Sc("dis", "tp", 0, COL.x, "T")] },
    mvAlt: { title: "Altitude", label: "Altitude", unit: "(km)", w: 0.8, lines: [Sc("alt", "km", 0, COL.mag, "areoid")] },
    mvStaN: { title: "STATIC nᵢ  H⁺ / O⁺ / O₂⁺", label: "STATIC n_{i}", unit: "(cm⁻³)", w: 0.9, log: true,
              lines: [Sc("kp", "stn", 0, FLUX_COL[0], "H^{+}"), Sc("kp", "stn", 1, FLUX_COL[1], "O^{+}"), Sc("kp", "stn", 2, FLUX_COL[2], "O_{2}^{+}")] },
    mvStaT: { title: "STATIC Tᵢ  H⁺ / O⁺ / O₂⁺", label: "STATIC T_{i}", unit: "(eV)", w: 0.9, log: true,
              lines: [Sc("kp", "stt", 0, FLUX_COL[0], "H^{+}"), Sc("kp", "stt", 1, FLUX_COL[1], "O^{+}"), Sc("kp", "stt", 2, FLUX_COL[2], "O_{2}^{+}")] },
    mvSweN: { title: "SWEA nₑ", label: "SWEA n_{e}", unit: "(cm⁻³)", w: 0.8, log: true, lines: [Sc("kp", "swn", 0, FLUX_COL[0], "SWEA")] },
    mvTe: { title: "Tₑ  LPW / SWEA", label: "T_{e}", unit: "(eV)", w: 0.8, log: true, lines: [Sc("kp", "te", 0, FLUX_COL[0], "LPW"), Sc("kp", "te", 1, FLUX_COL[1], "SWEA")] },
    mvPdyn: { title: "Dynamic pressure (SWIA)", label: "Dynamic pressure", unit: "(nPa)", w: 0.8, log: true, lines: [Sc("kp", "pdyn", 0, FLUX_COL[0], "SWIA")] },
    mvSep: { title: "SEP: ions 30 keV–1 MeV, electrons 30–300 keV", label: "SEP ions, e^{−}", unit: "(1/(cm²·s·sr))", w: 0.9, log: true,
             lines: [["ions 1F", 0], ["ions 2F", 1], ["e^{−} 1F", 2], ["e^{−} 2F", 3]].map(([nm, c]) => Sc("kp", "sep", c, FLUX_COL[c], nm)) },
    mvNgims: { title: "NGIMS neutrals", label: "NGIMS neutrals", unit: "(cm⁻³)", w: 0.9, log: true,   // Helios's order: CO₂ O N₂ Ar He CO NO
               lines: [["CO_{2}", 6], ["O", 1], ["N_{2}", 3], ["Ar", 5], ["He", 0], ["CO", 2], ["NO", 4]].map(([nm, c], k) => Sc("kp", "ngims", c, FLUX_COL[k % 6], nm)) },
    mvPot: { title: "S/C potential (LPW)", label: "S/C potential (LPW)", unit: "(V)", w: 0.8, zero: true, lines: [Sc("kp", "pot", 0, FLUX_COL[0], "LPW")] },
    // STEREO-A (Helios's fetchStereo)
    stT: { title: "Proton T", label: "Proton T", unit: "(eV)", w: 0.9, log: true, lines: [Sc("dis", "tp", 0, FLUX_COL[0], "Tp")] },
    stBeta: { title: "Plasma β", label: "Plasma β", unit: "", w: 0.8, log: true, lines: [Sc("stx", "beta", 0, FLUX_COL[0], "β")] },
    stP: { title: "Pressure", label: "Pressure", unit: "(nPa)", w: 0.9, log: true,
           lines: [Sc("stx", "p", 0, FLUX_COL[0], "total"), Sc("stx", "p", 1, FLUX_COL[1], "magnetic"), Sc("stx", "p", 2, FLUX_COL[2], "dynamic")] },
    stR: { title: "Heliocentric distance", label: "Heliocentric distance", unit: "(AU)", w: 0.7, lines: [Sc("stx", "r", 0, FLUX_COL[0], "r")] },
    stHet: { title: "HET flux", label: "HET flux", unit: "(1/(cm²·sr·s·MeV/n))", w: 1, log: true, lines: [] },
    stHfr: { title: "S/WAVES HFR", label: "HFR", unit: "(kHz)", w: 1, spec: "hfr", range: "radio", cbar: "sfu" },
    stLfr: { title: "S/WAVES LFR", label: "LFR", unit: "(kHz)", w: 1, spec: "lfr", range: "radio", cbar: "sfu" },
    // the Van Allen Probes (Helios's fetchRBSP)
    rbUH: { title: "EMFISIS Nₑ  (upper hybrid)", label: "N_{e} f_{uh}", unit: "(cm⁻³)", w: 0.8, log: true, lines: [Sc("uh", "v", 0, COL.ne, "N_{e} (f_{uh})")] },
    // Arase (Helios's fetchArase): HEP-L and LEP-i in number flux on their own keV axes
    arHep: { title: "HEP-L e⁻ omni", label: "HEP-L e^{−}", unit: "(keV)", w: 1, spec: "hepl", range: "nflux", cbar: "1/(cm²·s·sr·keV)" },
    arLepH: { title: "LEP-i H⁺ omni", label: "LEP-i H^{+}", unit: "(keV/q)", w: 1, spec: "lepH", range: "nflux", cbar: "1/(cm²·s·sr·keV)" },
    arLepO: { title: "LEP-i O⁺ omni", label: "LEP-i O^{+}", unit: "(keV/q)", w: 1, spec: "lepO", range: "nflux", cbar: "1/(cm²·s·sr·keV)" },
    // Geotail (Helios's fetchGeotail): CPI's scalar temperature and two-component hot-plasma flow, LEP and EPIC
    geT: { title: "CPI Tᵢ  (scalar)", label: "CPI T_{i}", unit: "(eV)", w: 0.9, log: true, lines: [Sc("cpiT", "v", 0, COL.mag, "T_{i}")] },
    geSpeed: { title: "Flow speed  |V|  CPI / LEP", label: "|V|", unit: "(km/s)", w: 0.8, floor: 0, lines: [Sc("cpiV", "speed", 0, COL.x, "CPI"), Sc("lep", "speed", 0, COL.z, "LEP")] },
    geHpV: { title: "CPI hot-plasma V  (≈GSE X–Y)", label: "V_{HP}", unit: "(km/s)", w: 0.9, zero: true, lines: [Sc("hpv", "v", 0, COL.x, "X"), Sc("hpv", "v", 1, COL.y, "Y")] },
    geLepN: { title: "LEP nᵢ  (key parameters)", label: "LEP n_{i}", unit: "(cm⁻³)", w: 0.8, log: true, lines: [Sc("lep", "n", 0, COL.ni, "N_{i}")] },
    geLepE: { title: "LEP e⁻ counts", label: "LEP e^{−}", unit: "(eV)", w: 1, spec: "lepE", range: "counts", cbar: "counts" },
    geLepI: { title: "LEP ion counts", label: "LEP ions", unit: "(eV)", w: 1, spec: "lepI", range: "counts", cbar: "counts" },
    geEpi: { title: "EPIC/ICS ions", label: "EPIC ions", unit: "(keV)", w: 1, spec: "epi", range: "nflux", cbar: "1/(cm²·s·sr·keV)" },
    geEpiE: { title: "EPIC e⁻ > 38 keV", label: "EPIC e^{−}", unit: "(1/(cm²·s·sr))", w: 0.8, log: true, lines: [Sc("epiE", "v", 0, COL.mag, "e^{−}")] },
    // TRACERS (Helios's fetchTRACERS): TRACERS-2's fluxgate
    tsFac: { title: "ΔB FAC  (IGRF removed)", label: "ΔB FAC", unit: "(nT)", w: 1, zero: true, lines: [Sc("tsb", "fac", 0, COL.x, "X"), Sc("tsb", "fac", 1, COL.y, "Y"), Sc("tsb", "fac", 2, COL.z, "Z")] },
    tsJpar: { title: "j∥  (upward +)", label: "j_{∥}", unit: "(µA/m²)", w: 0.9, zero: true, lines: [Sc("jpar", "v", 0, COL.mag, "j_{∥}")] },
    // Parker Solar Probe (Helios's fetchPSP)
    pspT: { title: "Proton T  (SPAN-I, partial)", label: "T_{p}", unit: "(eV)", w: 0.9, log: true, lines: [Sc("dis", "tp", 0, FLUX_COL[0], "T_{p} partial")] },
    pspTe: { title: "Electron core T  (QTN)", label: "T_{e}", unit: "(eV)", w: 0.8, log: true, lines: [Sc("qtn", "te", 0, FLUX_COL[1], "T_{e} core")] },
    // MESSENGER (Helios's fetchMESSENGER): FIPS's H⁺ spectrum and proton moments, and the altitude, from the PDS via AMDA
    hgFips: { title: "FIPS H⁺ spectrogram", label: "FIPS H^{+}", unit: "(eV/q)", w: 1, spec: "fips", range: "nflux", cbar: "1/(cm²·s·sr·keV)" },
    hgTp: { title: "FIPS Tₚ", label: "T_{p}", unit: "(eV)", w: 0.9, log: true, lines: [Sc("fipsm", "tp", 0, FLUX_COL[0], "T_{p}")] },
    hgPp: { title: "FIPS Pₚ", label: "P_{p}", unit: "(nPa)", w: 0.8, log: true, lines: [Sc("fipsm", "p", 0, FLUX_COL[1], "P_{p}")] },
    hgAlt: { title: "Altitude", label: "Altitude", unit: "(km)", w: 0.8, lines: [Sc("alt", "km", 0, COL.mag, "|r| − R_{M}")] },
    pspR: { title: "Heliocentric distance", label: "r", unit: "(R☉)", w: 0.7, lines: [Sc("dis", "r", 0, FLUX_COL[0], "r")] },
    // Solar Orbiter: SWA-PAS's proton temperature, and the distance from the Sun (hourly)
    soloT: { title: "Proton T  (SWA-PAS)", label: "T_{p}", unit: "(eV)", w: 0.9, log: true, lines: [Sc("dis", "tp", 0, FLUX_COL[0], "T_{p}")] },
    soloR: { title: "Heliocentric distance", label: "r", unit: "(AU)", w: 0.7, lines: [Sc("orb", "r", 0, FLUX_COL[0], "r")] },
  };
  for (const [k, c] of [["exbX", 0], ["exbY", 1], ["exbZ", 2]])
    KINDS[k] = { title: `E×B/B² vs V⊥  · ${"xyz"[c]}`, label: `V⊥_{${"xyz"[c]}}`, unit: "(km/s)", w: 0.8, zero: true, lazy: "edp", comp: c,
                 lines: [rotd(derive("efi", COL.mag, "E×B/B²", exb(c)), c, exb, () => "E×B/B²"),
                         Object.assign(rotd(derive("des", COL.z, "V_{e⊥}", vPerp(c)), c, vPerp, () => "V_{e⊥}"), { shift: midStamp }),
                         Object.assign(rotd(derive("dis", COL.x, "V_{i⊥}", vPerp(c)), c, vPerp, () => "V_{i⊥}"), { shift: midStamp })] };
  const NA = (title) => ({ title, avail: false });
  /** A subplot whose data are on their way: a bar to the bytes CDAWeb said it would send (the CDF subsets), or a
   *  moving segment with the megabytes so far where it did not say (HAPI). */
  const GROUP_NAME = { hpH: "HPCA H⁺", hpHepp: "HPCA He⁺⁺", hpHep: "HPCA He⁺", hpO: "HPCA O⁺", hpcaMom: "HPCA moments", edp: "EDP electric field", dsp: "DSP spectra" };
  function fetchingBar(ctx, R, g, n) {
    const P = SRC && SRC.progress ? SRC.progress(n, g) : null, w = Math.min(260, R.w * 0.5), x = R.x + (R.w - w) / 2, y = R.y + R.h / 2 + 2;
    const mb = (b) => (b / 1e6).toFixed(b < 1e7 ? 1 : 0);
    ctx.fillStyle = "rgba(29,29,34,0.10)"; ctx.fillRect(x, y, w, 4);
    ctx.fillStyle = ORANGE;
    let label = `fetching ${GROUP_NAME[g] || ""}…`;
    if (P && P.total > 0) {
      const f = clamp(P.loaded / P.total, 0, 1);
      ctx.fillRect(x, y, w * f, 4);
      label = `fetching ${GROUP_NAME[g] || ""} · ${mb(P.loaded)} of ${mb(P.total)} MB`;
    } else {
      const u = (performance.now() / 1400) % 1, seg = w * 0.28, a = x + (w + seg) * u - seg;
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, 4); ctx.clip(); ctx.fillRect(a, y, seg, 4); ctx.restore();
      if (P && P.loaded > 0) label = `fetching ${GROUP_NAME[g] || ""} · ${mb(P.loaded)} MB`;
    }
    rich(ctx, label, R.x + R.w / 2, y - 10, { size: 10.5, align: "center", color: INK2 });
  }
  const OVER_COL = ["#8e44ad", "#0e9aa7", "#c2185b", "#8d6e63", "#ee8a1c", "#1f6fd8"];
  /** "key#i": line i of subplot key, as the mission draws it. */
  function lineById(mission, id, relabel) {
    const [k, i] = id.split("#"), kind = KINDS[k] && Object.assign({}, kindOf(mission, k), relabel && relabel[k]);
    const line = kind && kind.lines && kind.lines[+i];
    return line ? { kind, line } : null;
  }
  // The sidebar's Plot selection, per mission: Helios's groups of subplots in its order (MMSPanels.swift), the stack a
  // window opens with, and the preset figures. A subplot whose data this demo does not carry is listed, greyed, as the app
  // lists it; a preset is offered when most of its subplots are here.
  const MISSIONS = {
    mms: {
      sections: [
        ["FPI", ["ionSpec", "elecSpec", "n", "ti", "te", "tanis", "p", "vi", "ve", NA("V⊥  (ion / electron)"), NA("e⁻ PAD  0–200 eV"), NA("e⁻ PAD  200 eV–2 keV"), NA("e⁻ PAD  2–30 keV")]],
        ["Fields", ["b", LIVE ? "e" : NA("E — electric field")]],
        ["Currents", ["jfpi", "jpar", "jperp", NA("Current  J (curlometer, 4 s/c)")]],
        ["Reconnection", [NA("Agyrotropy  √Q  (Swisdak 2016)"), NA("Nongyrotropy  D_ng  (Aunai 2013)"), LIVE ? "jdotE" : NA("J·E′ — dissipation"), NA("J∥·E∥ — parallel dissipation"), NA("D_e — dissipation (electron frame)"), NA("Pressure–strain  e⁻  (4 s/c)"), NA("Pressure–strain  ions  (4 s/c)"), LIVE ? "epE" : NA("E′ = E + Vₑ×B  (electron frame)"), LIVE ? "epI" : NA("E′ = E + Vᵢ×B  (ion frame)"), NA("E′ = E + V(H⁺)×B"), NA("E′ = E + V(He⁺)×B"), NA("E′ = E + V(O⁺)×B")]],
        ["Frozen-in", LIVE ? ["fzEx", "fzEy", "fzEz", "fzIx", "fzIy", "fzIz", "exbX", "exbY", "exbZ"]
          : [NA("E vs −Vₑ×B  · x"), NA("E vs −Vₑ×B  · y"), NA("E vs −Vₑ×B  · z"), NA("E vs −Vᵢ×B  · x"), NA("E vs −Vᵢ×B  · y"), NA("E vs −Vᵢ×B  · z"), NA("E×B/B² vs V⊥  · x"), NA("E×B/B² vs V⊥  · y"), NA("E×B/B² vs V⊥  · z")]],
        ["HPCA · composition", LIVE ? ["hpH", "hpHepp", "hpHep", "hpO", "hpN", "hpV", "hpVH", "hpVHep", "hpVHepp", "hpVO", "hpT", "hpP"]
          : [NA("Spectrogram  H⁺"), NA("Spectrogram  He⁺⁺"), NA("Spectrogram  He⁺"), NA("Spectrogram  O⁺"), NA("Densities  H⁺ He⁺ He⁺⁺ O⁺")]],
        ["HPCA · pitch angles", [NA("H⁺ PAD  1–300 eV"), NA("H⁺ PAD  300 eV–3 keV"), NA("H⁺ PAD  3–40 keV"), NA("He⁺ PAD  1–400 eV"), NA("He⁺ PAD  400 eV–4 keV"), NA("He⁺ PAD  4–40 keV"), NA("O⁺ PAD  1 eV–1 keV"), NA("O⁺ PAD  1–10 keV"), NA("O⁺ PAD  10–40 keV")]],
        ["Waves & potential", [LIVE ? "epsd" : NA("E-field spectrogram"), NA("B-field spectrogram"), LIVE ? "pot" : NA("Spacecraft potential")]],
        ["EIS · ExTOF omni flux", [NA("Protons"), NA("Helium"), NA("Oxygen")]],
        ["FEEPS · energetic particles", [NA("Electrons  omni"), NA("Ions  omni")]],
      ],
      stack: ["b", "ionSpec", "elecSpec", "n", "ti", "te", "vi", "ve", "jfpi"],
      presets: [
        ["Default", ["b", "ionSpec", "elecSpec", "n", "ti", "te", "vi", "ve", "jfpi"]],
        ["FPI overview", ["b", "ionSpec", "elecSpec", "n", "ti", "te", "p", "vi", "ve", "jfpi", "e", "jdotE"]],
        ["Frozen-in · Phan 2016", ["b", "n", "vi", "ve", "fzIx", "fzIy", "fzIz", "fzEx", "fzEy", "fzEz", "exbZ"]],
        ["HPCA composition", ["b", "hpH", "hpHepp", "hpHep", "hpO", "hpN", "hpVH", "hpVHepp", "hpVHep", "hpVO", "hpT", "hpP"]],
        ["HPCA pitch angles", ["b", "hpH", "pH40", "pH3", "pH03", "hpVH", "hpHep", "pHe40", "pHe4", "pHe04", "hpVHep", "hpO", "pO40", "pO10", "pO1", "hpVO"]],
        ["FEEPS summary", ["b", "feE", "feE1", "feE2", "feI"]],
      ],
    },
    tha: {
      sections: [["ESA", ["ionSpec", "elecSpec", "n", "ti", "te", "tanis", "vi", "ve"]], ["Fields", ["b", "e"]], ["SST · high energy", [NA("SST ion + e⁻ spectra")]]],
      relabel: { e: { title: "E — electric field (spin-fit · E·B = 0)", lazy: null } },
      stack: LIVE ? ["b", "ionSpec", "elecSpec", "n", "ti", "te", "tanis", "vi", "ve", "e"] : ["b", "ionSpec", "elecSpec", "n", "ti", "te", "vi", "ve", "e"],   // live: Helios's THEMIS default
    },
    c4: {
      sections: LIVE
        ? [["CIS", ["ionSpec", "n", "ti", "tanis", "vi", "comp"]], ["PEACE", ["elecSpec", "te", "ve"]], ["Fields", ["b"]],
           ["CIS · CODIF composition", [NA("CIS O⁺ spectrogram"), NA("CIS He⁺ spectrogram")]], ["WHISPER", [NA("Electron density")]]]
        : [["CIS · CODIF", ["ionSpec", "n", "ti", "vi"]], ["PEACE", ["elecSpec", "te", "ve", "jfpi"]], ["Fields", ["b"]],
           ["CIS · CODIF composition", [NA("CIS O⁺ spectrogram"), NA("CIS He⁺ spectrogram")]], ["WHISPER", [NA("Electron density (no data this day)")]]],
      // live: Helios's Cluster default (its CIS composition chart included); panels with no data that day drop out
      stack: LIVE ? ["b", "ionSpec", "elecSpec", "n", "ti", "te", "tanis", "vi", "ve", "comp"] : ["b", "ionSpec", "elecSpec", "n", "ti", "te", "vi", "ve"],
      relabel: { ionSpec: { spec: "isp", label: "H^{+}", title: "CODIF H⁺ spectrogram" }, elecSpec: { spec: "esp", ...(LIVE ? { label: "PEACE e^{−}" } : {}), title: "PEACE electron spectrogram" },
                 n: { lines: [Sc("dis", "n", 0, COL.ni, LIVE ? "N_{i}" : "N_{H⁺}"), Sc("des", "n", 0, COL.ne, "N_{e}")] } },
    },
  };
  Object.assign(MISSIONS, {
    omni: {
      sections: [["IMF", ["omBt", "omBz", "omBy", "omBx"]], ["Plasma", ["omV", "omNp", "omT", "omP", "omBeta"]],
                 ["Coupling", ["omEy", "omMa", "omMms", "omR0"]], ["Indices", ["omSymh", "omAe", "omPcn"]]],
      stack: ["omBt", "omBz", "omBy", "omV", "omNp", "omP", "omMa", "omR0"],
    },
    l1: {
      sections: [["MAG", ["b"]], ["Plasma", ["n", "vi", "swSpeed", "swT"]]],
      stack: ["b", "n", "vi", "swSpeed", "swT"],
      relabel: { n: { title: "Proton density", lines: [Sc("dis", "n", 0, COL.ni, "N_{i}"), Sc("des", "n", 0, COL.ne, "N_{e}")] }, vi: { title: "Proton velocity  V (GSE)" } },
    },
  });
  // MAVEN and STEREO-A, the subplots Helios's windows draw, in its order (fetchMAVEN, fetchStereo); MAVEN's further key
  // parameters are listed off, as Helios offers them on request
  MISSIONS.maven = {
    sections: [["MAG", ["b"]], ["SWIA · SWEA · LPW", ["elecSpec", "n", "vi", "mvTi", "swSpeed"]], ["Orbit", ["mvAlt"]],
               ["In-situ key parameters", ["mvStaN", "mvStaT", "mvSweN", "mvTe", "mvPdyn", "mvSep", "mvNgims", "mvPot"]]],
    stack: ["b", "elecSpec", "n", "vi", "mvTi", "swSpeed", "mvAlt"],
    relabel: { b: { title: "B — magnetic field (MSO)", label: "B MSO" }, vi: { title: "Ion velocity  Vᵢ (MSO, SWIA)" },
               elecSpec: { spec: "swea", range: "swea", label: "SWEA e^{−}", title: "SWEA electron spectrogram" },
               n: { title: "Density  Nᵢ (SWIA) / Nₑ (LPW)", lines: [Sc("dis", "n", 0, COL.ni, "N_{i}"), Sc("lpw", "n", 0, COL.ne, "N_{e}")] } },
  };
  MISSIONS.sta = {
    sections: [["IMPACT · PLASTIC", ["b", "n", "vi", "swSpeed", "stT", "stBeta", "stP", "stR"]], ["HET", ["stHet"]], ["S/WAVES", ["stHfr", "stLfr"]]],
    stack: ["b", "n", "vi", "swSpeed", "stT", "stBeta", "stP", "stR", "stHet", "stHfr", "stLfr"],
    relabel: { b: { title: "B — magnetic field (RTN)", label: "B RTN", lines: [Sc("fgm", "b", 3, COL.mag, "|B|"), Vc("fgm", "b", 0, COL.x, "R"), Vc("fgm", "b", 1, COL.y, "T"), Vc("fgm", "b", 2, COL.z, "N")] },
               n: { title: "Proton density", lines: [Sc("dis", "n", 0, COL.ni, "N_{p}")] },
               vi: { title: "Proton velocity  V (RTN)", lines: [Vc("dis", "v", 0, COL.x, "R"), Vc("dis", "v", 1, COL.y, "T"), Vc("dis", "v", 2, COL.z, "N")] } },
  };
  MISSIONS.goes = { sections: [["MAG", ["b"]], ["X-rays", ["gX"]], ["Particles", ["gP", "gE", "gDP", "gDE"]]], stack: ["b", "gX", "gP", "gE", "gDP", "gDE"],
                    relabel: { b: { title: "B — magnetic field (GSE)" } } };
  MISSIONS.idx = { sections: [["Upstream", ["giMach", "giMach2"]], ["Ground", ["giKp", "giAeal", "giAu", "giSymh", "giDst"]]],
                   stack: ["giMach", "giKp", "giAeal", "giAu", "giSymh"] };          // Dst off: SYM-H is its 1-min counterpart
  // the Van Allen Probes, Arase, Geotail, TRACERS and Parker Solar Probe: the subplots Helios's windows draw (fetchRBSP,
  // fetchArase, fetchGeotail, fetchTRACERS, fetchPSP), its opt-in products listed off, the app's own products greyed
  const B_GSE = { title: "B — magnetic field (GSE)" };
  MISSIONS.rbsp = {
    sections: [["EMFISIS", ["b", "rbUH"]], ["ECT · HOPE", ["n", "ti", "te", "tanis"]]],
    stack: ["b", "n", "rbUH", "ti", "te"],
    relabel: { b: B_GSE, n: { title: "Density  Nᵢ >30 eV / Nₑ >200 eV  (HOPE, partial)", lines: [Sc("dis", "n", 0, COL.ni, "N_{i}"), Sc("des", "n", 0, COL.ne, "N_{e}")] },
               ti: { title: "Proton temperature  (HOPE, >30 eV)", label: "T_{p}", lines: [Sc("dis", "tperp", 0, COL.perp, "T_{p⊥}"), Sc("dis", "tpar", 0, COL.par, "T_{p∥}")] },
               te: { title: "Electron temperature  (HOPE, >200 eV)" } },
  };
  MISSIONS.arase = {
    sections: [["MGF", ["b"]], ["MEP · HEP", ["elecSpec", "ionSpec", "arHep"]], ["LEP", ["arLepH", "arLepO"]],
               ["PWE · EFD", [NA("PWE/OFA E-field wave spectra"), NA("PWE/OFA B-field wave spectra"), NA("EFD spin-fit E and potential")]]],
    stack: ["b", "elecSpec", "ionSpec", "arHep"],
    relabel: { b: B_GSE, elecSpec: { spec: "mepe", range: "des", label: "MEP-e e^{−}", title: "MEP-e electron spectrogram" },
               ionSpec: { spec: "mepi", range: "dis", label: "MEP-i ions", title: "MEP-i ion spectrogram" } },
  };
  MISSIONS.geotail = {
    sections: [["MGF", ["b"]], ["CPI", ["n", "geT", "vi", "geSpeed", "geHpV"]], ["LEP · EPIC", ["geLepN", "geLepE", "geLepI", "geEpi", "geEpiE"]]],
    stack: ["b", "n", "geT", "vi", "geSpeed", "geHpV", "geLepN"],
    relabel: { b: B_GSE, n: { title: "Ion density  (CPI)", lines: [Sc("dis", "n", 0, COL.ni, "N_{i}")] },
               vi: { title: "Ion velocity  V  (≈GSE, CPI solar wind)", lines: XYZ("cpiV", "v") } },
  };
  MISSIONS.tracers = {
    sections: [["ACI · ACE", ["ionSpec", "elecSpec", NA("Ions ↓  (≤ 30° of B↓)"), NA("Ion PA  0.1–10 keV"), NA("e⁻ PA  < 0.2 keV"), NA("e⁻ PA  0.2–2 keV"), NA("e⁻ PA  > 2 keV"), NA("Precipitating energy flux"), NA("e⁻ ↓ mean energy")]],
               ["MAG  (TRACERS-2)", ["tsFac", "tsJpar", NA("ΔB SM"), NA("|B|")]], ["EFI", [NA("Probe potential"), NA("E-field power  (x+y)")]]],
    stack: ["ionSpec", "elecSpec", "tsFac", "tsJpar"],
    relabel: { ionSpec: { spec: "isp", label: "ACI ions", title: "ACI ion spectrogram" }, elecSpec: { spec: "esp", label: "ACE e^{−}", title: "ACE electron spectrogram" } },
  };
  MISSIONS.psp = {
    sections: [["FIELDS", ["b", "pspTe"]], ["SWEAP · SPAN-I", ["n", "vi", "swSpeed", "pspT"]], ["Orbit", ["pspR"]], ["SWEAP · SPAN-e", [NA("SPAN-e electron spectrogram"), NA("SPAN-e PAD  250–600 eV")]]],
    stack: ["b", "n", "vi", "swSpeed", "pspT", "pspTe", "pspR"],
    relabel: { b: { title: "B — magnetic field (RTN)", label: "B RTN", lines: [Sc("fgm", "b", 3, COL.mag, "|B|"), Vc("fgm", "b", 0, COL.x, "R"), Vc("fgm", "b", 1, COL.y, "T"), Vc("fgm", "b", 2, COL.z, "N")] },
               n: { title: "Density  Nᵢ (SPAN-I, partial) / Nₑ (QTN)", lines: [Sc("dis", "n", 0, COL.ni, "N_{i} partial"), Sc("qtn", "n", 0, COL.ne, "N_{e} QTN")] },
               vi: { title: "Proton velocity  V  (RTN, SPAN-I partial)", lines: [Vc("dis", "v", 0, COL.x, "R"), Vc("dis", "v", 1, COL.y, "T"), Vc("dis", "v", 2, COL.z, "N")] },
               swSpeed: { title: "Flow speed  (SPAN-I, partial)" } },
  };
  MISSIONS.solo = {
    sections: [["MAG", ["b"]], ["SWA · PAS", ["n", "vi", "swSpeed", "soloT"]], ["Orbit", ["soloR"]], ["SWA · EAS", [NA("EAS electron spectrogram")]]],
    stack: ["b", "n", "vi", "swSpeed", "soloT"],
    relabel: { b: { title: "B — magnetic field (RTN)", label: "B RTN", lines: [Sc("fgm", "b", 3, COL.mag, "|B|"), Vc("fgm", "b", 0, COL.x, "R"), Vc("fgm", "b", 1, COL.y, "T"), Vc("fgm", "b", 2, COL.z, "N")] },
               // RPW's density (AMDA) ends on 2025-04-24: after that the line and its name go (`optional`)
               n: { title: "Density  Nᵢ (SWA-PAS) / Nₑ (RPW)", titleAlone: "Density  Nᵢ (SWA-PAS)",
                    lines: [Sc("dis", "n", 0, COL.ni, "N_{i} PAS"), Object.assign(Sc("rpw", "n", 0, COL.ne, "N_{e} RPW"), { optional: true })] },
               vi: { title: "Proton velocity  V  (RTN, SWA-PAS)", lines: [Vc("dis", "v", 0, COL.x, "R"), Vc("dis", "v", 1, COL.y, "T"), Vc("dis", "v", 2, COL.z, "N")] },
               swSpeed: { title: "Flow speed  (SWA-PAS)" } },
  };
  // MESSENGER in orbit (Helios's fetchMESSENGER): MAG, FIPS and the altitude; the observed densities by species are the app's
  MISSIONS.messenger = {
    sections: [["MAG", ["b"]], ["FIPS", ["hgFips", "n", "hgTp", "hgPp", NA("Observed densities  H⁺ He²⁺ He⁺ Na⁺ O⁺")]], ["Orbit", ["hgAlt"]]],
    stack: ["b", "hgFips", "n", "hgTp", "hgAlt"],
    relabel: { b: { title: "B — magnetic field (MSO)", label: "B MSO" }, n: { title: "Proton density  nₚ (FIPS)", lines: [Sc("fipsm", "n", 0, COL.ni, "N_{p}")] } },
  };
  for (const k of ["tha", "c4", "omni", "l1", "goes", "idx", "maven", "sta", "rbsp", "arase", "geotail", "tracers", "psp", "solo", "messenger"]) MISSIONS[k].presets = [["Default", MISSIONS[k].stack]];
  /** The subplot `key` as the given mission draws it. */
  function kindOf(mission, key) {
    const k = KINDS[key], r = MISSIONS[mission].relabel && MISSIONS[mission].relabel[key];
    return r ? Object.assign({}, k, r) : k;
  }
  /** Whether a window's data carry subplot `key`. */
  function has(D, mission, key) {
    const k = KINDS[key] && Object.assign({}, kindOf(mission, key), D.relabel && D.relabel[key]);
    if (!k) return false;
    const ok = (S) => !!S && (!LIVE || S.t.length > 0);       // live: a record set with nothing that day does not count
    if (LIVE && k.lazy && mission === "mms" && !(D.lazyDone && D.lazyDone[k.lazy])) return true;   // fetched when first drawn
    return k.spec ? ok(D.sv[k.spec]) : k.lines.some(l => ok(D.sv[l.ds]));
  }

  // ───────────────────────── the corrections, as Helios applies them ─────────────────────────
  /** Despike.outlierIndices: a sample more than 10 MAD-σ from the median of the 12 on each side is flagged, and a run
   *  of more than 3 flagged samples is kept — a jet, not a spike. A missing sample is not one of a run. Returns the flags, 1 = drop. */
  function outliers(vals) {
    const n = vals.length, flag = new Uint8Array(n);
    if (n < 25) return flag;
    const w = [];
    for (let i = 0; i < n; i++) {
      const v = vals[i];
      if (!isFinite(v)) continue;
      w.length = 0;
      for (let j = Math.max(0, i - 12); j <= Math.min(n - 1, i + 12); j++) if (j !== i && isFinite(vals[j])) w.push(vals[j]);
      if (w.length < 12) continue;
      w.sort((p, q) => p - q);
      const med = w[w.length >> 1];
      for (let k = 0; k < w.length; k++) w[k] = Math.abs(w[k] - med);
      w.sort((p, q) => p - q);
      const mad = w[w.length >> 1] * 1.4826;
      if (mad > 0 && isFinite(mad) && Math.abs(v - med) > 10 * mad) flag[i] = 1;
    }
    for (let i = 0; i < n;) {
      if (!flag[i]) { i++; continue; }
      let j = i;
      while (j < n && flag[j]) j++;
      if (j - i > 3) for (let k = i; k < j; k++) flag[k] = 0;
      i = j;
    }
    return flag;
  }
  /** Boxcar mean over w samples, centered; the edges keep their raw values and a missing sample stays missing (Helios's
   *  Smooth traces). */
  function boxcar(vals, w) {
    const n = vals.length, out = Float64Array.from(vals), h0 = Math.ceil((w - 1) / 2), h1 = w - 1 - h0;
    let s = 0, c = 0;
    const add = (v, k) => { if (isFinite(v)) { s += k * v; c += k; } };
    for (let j = 0; j < Math.min(n, w); j++) add(vals[j], 1);
    for (let i = h0; i < n - h1; i++) {
      if (i > h0) { add(vals[i - h0 - 1], -1); add(vals[i + h1], 1); }
      if (c && isFinite(vals[i])) out[i] = s / c;
    }
    return out;
  }
  /** What "Despike" filters (SpacecraftSeries.despiked): the moments, temperatures, velocities and V⊥, the currents,
   *  E, E′ and J·E′. Never B, the spectrograms, the pressures, HPCA, the potential or the OMNI, GOES and index rows;
   *  in the frozen-in and drift rows only E and V⊥, not the −V×B and E×B drawn beside them. */
  const DESPIKED = /^(n|ti|te|tanis|vi|ve|jfpi|jpar|jperp|e|epE|epI|jdotE|exb[XYZ]|fz[EI][xyz])$/;
  const spikes = (line, key) => line.ds !== "fgm" && DESPIKED.test(key || "") && !/×B/.test(line.label || "");
  const memo = (S, key, make) => { const m = S.__memo || (S.__memo = new Map()); if (!m.has(key)) m.set(key, make()); return m.get(key); };

  // ───────────────────────── MVA-B, as Helios solves it ─────────────────────────
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit3 = (a) => { const m = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / m, a[1] / m, a[2] / m]; };
  const mul3 = (A, B) => A.map(r => [0, 1, 2].map(c => r[0] * B[0][c] + r[1] * B[1][c] + r[2] * B[2][c]));
  const apply3 = (R, v) => [dot3(R[0], v), dot3(R[1], v), dot3(R[2], v)];
  /** A symmetric 3 × 3 matrix's eigenvalues, largest first, and their unit vectors (cyclic Jacobi). */
  function eig3(M0) {
    const M = M0.map(r => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    for (let sweep = 0; sweep < 50; sweep++) {
      let off = 0;
      for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
        off += M[p][q] ** 2;
        if (Math.abs(M[p][q]) < 1e-14) continue;
        const th = 0.5 * Math.atan2(2 * M[p][q], M[q][q] - M[p][p]), c = Math.cos(th), s = Math.sin(th);
        for (let k = 0; k < 3; k++) { const a1 = M[k][p], a2 = M[k][q]; M[k][p] = c * a1 - s * a2; M[k][q] = s * a1 + c * a2; }
        for (let k = 0; k < 3; k++) { const a1 = M[p][k], a2 = M[q][k]; M[p][k] = c * a1 - s * a2; M[q][k] = s * a1 + c * a2; }
        for (let k = 0; k < 3; k++) { const a1 = V[k][p], a2 = V[k][q]; V[k][p] = c * a1 - s * a2; V[k][q] = s * a1 + c * a2; }
      }
      if (off < 1e-24) break;
    }
    const e = [0, 1, 2].map(i => ({ l: M[i][i], v: [V[0][i], V[1][i], V[2][i]] })).sort((p, q) => q.l - p.l);
    return { values: e.map(x => x.l), vectors: e.map(x => x.v) };
  }
  /** The B vectors in [a, b] — burst where the window has it — and whether every one is native-cadence burst FGM. */
  function bIn(D, a, b) {
    const pts = [], ts = [];
    let native = true;
    for (const [L, i0, i1] of runs(D, "fgm", a, b, true)) {
      const v = L.b, st = L.cols.b, burst = !!(D.bu && L === D.bu.fgm);
      for (let i = Math.max(0, i0); i < Math.min(L.t.length, i1); i++) {
        const t = L.t[i], x = v[i * st], y = v[i * st + 1], z = v[i * st + 2];
        if (t < a || t > b || !isFinite(x) || !isFinite(y) || !isFinite(z)) continue;
        pts.push([x, y, z]); ts.push(t);
        if (!burst) native = false;
      }
    }
    return { pts, ts, native };
  }
  /** MVAB.compute: the variance matrix of B, L its maximum-variance direction and N the minimum, signed N_x ≥ 0 and
   *  L_z ≥ 0, and M = N × L. */
  function mvaBAxes(pts) {
    const n = pts.length, m = [0, 0, 0], M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of pts) { m[0] += p[0] / n; m[1] += p[1] / n; m[2] += p[2] / n; }
    for (const p of pts) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[r][c] += (p[r] - m[r]) * (p[c] - m[c]) / n;
    const { values, vectors } = eig3(M);
    let L = vectors[0], N = vectors[2];
    if (N[0] < 0) N = N.map(x => -x);
    if (L[2] < 0) L = L.map(x => -x);
    return { l: L, m: cross3(N, L), n: N, lambda: values };
  }
  /** LMNSolver.solve(.mvaB): the frame, the eigenvalue ratios, the normal's error cone (Sonnerup & Scheible 1998
   *  eq. 8.23) and its stability over seven intervals 0.5–2× this one about its center (Denton et al. 2018, Table 3). */
  function solveMVAB(D, a, b) {
    const { pts, ts, native } = bIn(D, a, b);
    if (pts.length < 8) return { error: `MVA-B needs at least 8 B vectors in the interval (found ${pts.length}).` };
    const f = mvaBAxes(pts), [l1, l2, l3] = f.lambda, K = pts.length;
    const cone = (lj) => { const d = l3 - lj, v = l3 / (K - 1) * lj / (d * d); return v >= 0 && isFinite(v) ? Math.sqrt(v) * 180 / Math.PI : NaN; };
    const c = (a + b) / 2, frames = [f];
    for (const k of [-3, -2, -1, 1, 2, 3]) {
      const h = (b - a) * 2 ** (k / 3) / 2, q = bIn(D, c - h, c + h);
      if (q.pts.length >= 8) frames.push(mvaBAxes(q.pts));
    }
    const stability = frames.length >= 4 ? ["l", "m", "n"].map(ax => {
      const al = frames.map(g => (dot3(g[ax], f[ax]) < 0 ? g[ax].map(x => -x) : g[ax]));
      const avg = unit3(al.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]));
      return al.reduce((s, v) => s + Math.acos(clamp(dot3(v, avg), -1, 1)), 0) / al.length * 180 / Math.PI;
    }) : null;
    const dt = [];
    for (let i = 1; i < ts.length; i++) if (ts[i] > ts[i - 1]) dt.push(ts[i] - ts[i - 1]);
    dt.sort((p, q) => p - q);
    const md = dt[dt.length >> 1] || 0;
    const cadence = md < 0.02 ? `${Math.round(1 / md)} Hz` : md < 1 ? `${Math.round(md * 1000)} ms` : `${md.toFixed(1)} s`;
    return { frame: Object.assign(f, { method: "MVA-B", a, b, ratio: l2 / l3, tangent: l1 / l2, cones: [cone(l1), cone(l2)], stability, samples: K, cadence, native }) };
  }

  // the boundary layers Helios paints (BoundaryKind)
  const REGIONS = [
    { key: "llbl", name: "LLBL", short: "LLBL", color: "#3B82F6" }, { key: "msbl", name: "MSBL", short: "MSBL", color: "#8B5CF6" },
    { key: "sphere", name: "Magnetosphere inflow", short: "Msph", color: "#22C55E" }, { key: "sheath", name: "Magnetosheath inflow", short: "Msh", color: "#F59E0B" },
    { key: "mpBL", name: "Magnetopause BL", short: "MP BL", color: "#EF4444" },
  ];
  const REGION = Object.fromEntries(REGIONS.map(r => [r.key, r]));
  const hexA = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

  /**
   * A craft's stack plot in a pair of canvases: the plot, and the overlay over it (tracker, cut lines, the LMN interval's
   * handles, painted regions). D is the craft's data (useCraft); cfg is live — the window's sidebar writes it:
   * { mission, stack, coverage, tracker, spintone, outliers, smooth, smoothW, lmn: {R} | null, marks: [{t, color}],
   *   onMark(k, t), interval: {a, b, live, label} | null, onInterval(a, b), bands: [{kind, a, b}], paint, onPaint(kind, a, b) }.
   */
  // ── Helios's resolution tiers (HSODataClient.dataTier), by the window's ±range: ≤ 20 min the data as they are;
  //    ≤ 2 h burst kept, B box-averaged to 0.15 s and the burst electron moments onto the ion records; wider, burst
  //    dropped and B box-averaged to 4.5 s. Spectrograms and the ions are untouched (reduceElectronsToIonGrid). ──
  const NOT_AVG = new Set(["t", "spec", "eidx", "specLog", "store", "edges"]);
  /** Every per-record field of S averaged over boxes [lo_k, hi_k) (NaN skipped; empty boxes NaN), stamped at grid. lasts: how long a record of the grid is, where that is known. */
  function boxSet(S, grid, lo, hi, lasts) {
    const n = S.t.length, m = grid.length, out = { t: Float64Array.from(grid), cols: {}, lift: S.lift, lasts };
    const keys = Object.keys(S.cols || {}).filter(k => !NOT_AVG.has(k) && S[k] && S[k].length === n * S.cols[k] && !(S[k] instanceof Uint8Array));
    for (const k of keys) { out[k] = new Float32Array(m * S.cols[k]).fill(NaN); out.cols[k] = S.cols[k]; }
    let j0 = 0;
    for (let g = 0; g < m; g++) {
      while (j0 < n && S.t[j0] < lo[g]) j0++;
      let j1 = j0; while (j1 < n && S.t[j1] < hi[g]) j1++;
      if (j1 > j0) for (const k of keys) {
        const st = S.cols[k], src = S[k], dst = out[k];
        for (let c = 0; c < st; c++) { let sum = 0, cnt = 0; for (let j = j0; j < j1; j++) { const v = src[j * st + c]; if (isFinite(v)) { sum += v; cnt++; } } if (cnt) dst[g * st + c] = sum / cnt; }
      }
    }
    cadence(out);
    return out;
  }
  /** boxAverageRegular: a regular grid over the set's own span at `step` s, each box centered on its stamp. */
  function regularSet(S, step) {
    if (!S || S.t.length < 2 || S.dt >= step) return S;      // already as coarse as the tier asks
    const t0 = S.t[0], m = Math.floor((S.t[S.t.length - 1] - t0) / step) + 1;
    if (m < 2) return S;
    const grid = Float64Array.from({ length: m }, (_, k) => t0 + k * step);
    return boxSet(S, grid, grid.map(t => t - step / 2), grid.map(t => t + step / 2));
  }
  /** onIonGrid: the electron records inside each ion record's accumulation [tᵢ, tᵢ₊₁), on the ion stamps. Beside a hole
   *  in the ions the record is its own length and no more (where that is not known, 1.1 of the usual spacing at most): the electrons of the hole are not its. */
  function onIonGrid(E, I) {
    if (!E || !I || I.t.length < 2) return E;
    // Helios's desRecords: the electron records whose MIDDLE falls in the ion record's accumulation (stamps are starts)
    const g = I.t, h = (E.lasts || E.dt || 0) / 2, lo = Float64Array.from(g, t => t - h);
    const hi = Float64Array.from(g, (t, k) => (k + 1 < g.length ? Math.min(g[k + 1], t + (I.lasts || 1.1 * I.dt)) : t + (I.lasts || I.dt)) - h);
    return boxSet(E, g, lo, hi, I.lasts);
  }
  function tierOf(span) { return span <= 1200 ? "native" : span <= 7200 ? "reduced" : "survey"; }
  /** A view narrower than this draws burst as sampled whatever the window's range is; so does a window told to
   *  (app.fullBurst, from the burst badge's card, as Helios's "Load burst" does). The burst is already in the page. */
  const FULL_BELOW = 300;
  const setIds = new WeakMap(), setId = (S) => { if (!S) return 0; if (!setIds.has(S)) setIds.set(S, setId.n = (setId.n || 0) + 1); return setIds.get(S); };
  function tierView(D0, tier) {
    if (tier === "native") return D0;
    const key = `tier|${tier}|${[D0.sv, D0.bu || {}].map(T => Object.keys(T).map(k => (k === "__memo" ? "" : setId(T[k])))).join("|")}`;   // (by the record sets themselves: one that is asked for again takes the place of the first)
    return memo(D0.sv, key, () => {
      const V = Object.create(D0), step = tier === "reduced" ? 0.15 : 4.5;
      V.sv = Object.assign({}, D0.sv, { fgm: regularSet(D0.sv.fgm, step) });
      if (tier === "survey") V.bu = null;
      else if (D0.bu) V.bu = Object.assign({}, D0.bu, { fgm: regularSet(D0.bu.fgm, step), des: onIonGrid(D0.bu.des, D0.bu.dis) });
      V.tier = tier;
      return V;
    });
  }
  function Panel(D, app, cv, over, cfg = {}) {
    const D0 = D;                                          // the window's own view; D is its resolution tier's while drawing
    cfg = Object.assign({ mission: "mms", coverage: true, tracker: true, spintone: true, smooth: false, smoothW: 10, outliers: false,
                          lmn: null, marks: [], interval: null, bands: [], paint: null, title: null, still: false, fs: 1 }, cfg);
    // cfg.title: the craft's name over the figure; cfg.still: no handles, selection or tracker; cfg.fs: how much larger
    // the type is than the screen's. All three are the saved PNG's.
    let L = null;                                          // the layout last drawn
    const tiers = () => (D.bu ? [D.sv, D.bu] : [D.sv]);
    const P = {                                             // what derived lines need: the FGM and J beside a record set
      fgmFor: (S) => tiers().find(T => T.des === S || T.dis === S)?.fgm,
      jFor: (S) => (S.j ? (i, c) => S.j[i * 3 + c] + (cfg.spintone && S.vst ? QE * S.n[i] * S.vst[i * 3 + c] : 0) : null),
      /** Another instrument's record set beside S: the same tier's (burst beside burst) where it has one, else survey. */
      set: (S, ds) => { const T = tiers().find(T => Object.values(T).includes(S)); const O = (T && T[ds] && T[ds].t.length ? T[ds] : D.sv[ds]); return O && O.t.length ? O : null; },
      /** A velocity set's bulk velocity, the electrons' with the spin-tone removed where that correction is on. */
      vel: (S) => (S.v && S.cols.v === 3 ? (i, c) => S.v[i * 3 + c] - (cfg.spintone && S.vst ? S.vst[i * 3 + c] : 0) : null),
    };
    /** One stored component, with the spin-tone correction where it applies. */
    function component(line, S, c) {
      const v = S[line.name], st = S.cols[line.name];
      if (cfg.spintone && line.ds === "des" && S.vst && line.name === "v") return (i) => v[i * st + c] - S.vst[i * 3 + c];
      if (cfg.spintone && line.ds === "des" && S.vst && line.name === "j") return (i) => v[i * st + c] + QE * S.n[i] * S.vst[i * 3 + c];
      return (i) => v[i * st + c];
    }
    /** One line's values over a record set, with the corrections and the LMN frame applied. A vector sample is dropped
     *  when any of its components is an outlier, as Helios drops the whole measurement. */
    function accessor(line, R, rowKey) {
      return (S) => {
        let f;
        if (line.derive && line.rot && R) {                // a derived vector, turned into LMN
          const g = [0, 1, 2].map(cc => line.rot(cc)(S, P)), r = R[line.c];
          f = g.every(Boolean) ? (i) => r[0] * g[0](i) + r[1] * g[1](i) + r[2] * g[2](i) : null;
        } else if (line.derive) f = line.derive(S, P);
        else {
          if (!S[line.name]) return null;
          if (line.vec && R) { const g = [0, 1, 2].map(c => component(line, S, c)), r = R[line.c]; f = (i) => r[0] * g[0](i) + r[1] * g[1](i) + r[2] * g[2](i); }
          else f = component(line, S, line.c);
        }
        if (!f) return null;
        const n = S.t.length, id = `${line.ds}.${line.name || line.label}.${line.c ?? ""}|${cfg.spintone}${line.rot && R ? `|${R.flat().map(x => x.toFixed(5)).join()}` : ""}`;
        let bad = null;                                    // the removed outliers
        if (cfg.outliers && spikes(line, rowKey)) {
          bad = memo(S, `bad|${line.vec ? `${line.name}|${cfg.spintone}` : id}`, () => {
            if (!line.vec) return outliers(Float64Array.from({ length: n }, (_, i) => f(i)));
            const out = new Uint8Array(n);
            for (let c = 0; c < 3; c++) { const g = component(line, S, c), fl = outliers(Float64Array.from({ length: n }, (_, i) => g(i))); for (let i = 0; i < n; i++) out[i] |= fl[i]; }
            return out;
          });
          const g = f;
          f = (i) => (bad[i] ? NaN : g(i));
        }
        if (cfg.smooth) {
          const g = f, arr = memo(S, `sm|${id}|${R ? R.flat().map(x => x.toFixed(5)).join() : ""}|${cfg.outliers}|${cfg.smoothW}`,
                                  () => boxcar(Float64Array.from({ length: n }, (_, i) => g(i)), cfg.smoothW));
          f = (i) => arr[i];
        }
        if (S.lift || bad) { const g = f; f = (i) => g(i); if (S.lift) f.lift = true; else f.cut = (i) => bad[i] === 1; }   // (where its line has the pen up: stroke())
        return f;
      };
    }
    const LMN = ["L", "M", "N"];
    /** A line's legend: under LMN a turned vector names its axis (E_L, or the line's own name where the row says it). */
    const legendOf = (line, R) => (R && (line.vec || line.rot) ? (line.lmnLabel ? line.lmnLabel(LMN[line.c]) : LMN[line.c]) : line.label);
    let versions = null;                                   // OMNI: { two, one, pcn }, the versions the last draw shows
    let barOn = false, info = { burst: null, e: null };    // the coverage bar this draw, and where its info badges go
    /** The pitch and the type of `n` lines' names beside a row `h` px high: they give way in a short row, and stand in two columns
     *  of `m` where one would run past the row (STEREO-A's 14 HET energies lay on each other and on the next row). */
    const legendType = (n, h) => {
      const cols = 7 * n > h ? 2 : 1, m = Math.ceil(n / cols), lh = Math.min(11.5, Math.max(7, m > 1 ? (h - 10) / (m - 1) : 11.5));
      return { lh, size: Math.min(9, Math.max(6.5, lh - 1.5)), cols, m };
    };
    /** Helios's StackGeom: the left margin holds the widest name or unit and the tick numbers, the right the legend
     *  or a color bar, the top the title and the rate bars, the bottom the tick labels and the date. */
    function layout(ctx, w, h, rows) {
      const narrow = w < 500, multi = app.b - app.a > 86400, tickW = narrow ? 24 : 28;
      const labelW = Math.max(20, ...rows.flatMap(r => [narrow ? r.short || r.label : r.label, r.unit].filter(Boolean).map(str => rich(ctx, str, 0, 0, { size: 9, measure: true }))));
      // (the margin is as wide as the longest name of a line, in the type its row has: GOES's energy bands ran past the window)
      const all = cfg.wordy || cfg.still, rowH = (h - (barOn ? 20 : 8) - (multi ? 58 : 48)) / rows.length;
      const legendW = Math.max(0, ...rows.flatMap(r => { const ls = (r.lines || []).filter(ln => ln.label), t = legendType(ls.length, rowH), size = all ? 9 : t.size; return ls.map(ln => t.cols * (rich(ctx, ln.label, 0, 0, { size, weight: 600, measure: true }) + 6) - 6); }));
      const left = Math.round(Math.max(46, 4 + labelW + 5 + tickW + 5)), right = Math.max(narrow ? 46 : 54, Math.ceil(legendW) + 11);
      const top = cfg.title ? (barOn ? 32 : 20) : (barOn ? 20 : 8), bottom = multi ? 58 : 48;
      const H = h - top - bottom, edge = (i) => Math.round(top + H * i / rows.length);   // whole points: stacked frames stay flush
      const rr = rows.map((r, k) => ({ x: left, y: edge(k), w: Math.round(w - left - right), h: edge(k + 1) - edge(k), row: r, k }));
      return { w, h, narrow, top, bottom, labelRight: left - 4 - tickW - 5, plot: { x: left, y: top, w: Math.round(w - left - right), h: edge(rows.length) - top }, rows: rr };
    }

    function draw() {
      if (!cv.clientWidth) return;
      const { ctx, w, h, dpr } = sizeCanvas(cv), a = app.a, b = app.b;
      sizeCanvas(over);
      const mission = cfg.mission, keys = cfg.stack || MISSIONS[mission].stack;
      D = LIVE && mission === "mms" && app.home ? tierView(D0, app.fullBurst || b - a <= FULL_BELOW ? "native" : tierOf(app.home[1] - app.home[0])) : D0;
      if (D.sv.efiN && mission === "mms") D.sv.efi = D0.sv.efi = b - a <= 240 ? D.sv.efiN : b - a <= 7200 ? D.sv.efi15 : D.sv.efi45;
      let rows = keys.map(k => Object.assign({ key: k }, kindOf(mission, k), D.relabel && D.relabel[k])).filter(r => r.title && r.avail !== false);
      // live, other missions: as Helios, which fetches only the window, a subplot with nothing in the window is left out. One on a log axis with
      // records there of which none is above 0 is not drawn either: its zeros are measurements, and a saved file has them (L.unseen, table())
      const edits = cfg.edits || {};
      let unseen = [];
      if (LIVE && mission !== "mms") {
        const inWin = (ds, acc, log) => runs(D, ds, a, b, true).some(([S, i0, i1]) => {
          const f = acc ? acc(S) : null;
          if (!acc && S.begin) for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) if (S.begin[i] < b && S.until[i] > a) return true;   // a record painted in the window, wherever its tag is
          if (acc && !f) return false;
          for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) if (S.t[i] >= a && S.t[i] <= b && (!f || (log ? f(i) > 0 : isFinite(f(i))))) return true;   // (0 has no place on a log axis)
          return false;
        });
        const isLog = (r) => r.log && ((cfg.edits || {})[r.key] || {}).logY !== false;   // (the editor can make the axis linear)
        const kept = rows.filter(r => (r.spec ? inWin(r.spec, null) : r.lines.some(line => inWin(line.ds, accessor(line, null), isLog(r)))));
        const zeros = rows.filter(r => isLog(r) && !kept.includes(r) && r.lines.some(line => inWin(line.ds, accessor(line, null), false)));
        if (kept.length) rows = kept;
        if (kept.length) unseen = zeros;
        else rows = rows.map(r => (zeros.includes(r) ? Object.assign({}, r, { zeros: true }) : r));   // (nothing else is chosen: the frame stays, and stands empty)
      }
      rows = rows.concat(unseen.map(r => Object.assign({}, r, { unseen: true })));   // (they take the editor's changes with the others)
      // the subplot editor's changes (right-click a subplot): its own lines hidden, other quantities overplotted (another
      // unit against a right-hand axis), log y, axis and color limits
      rows = rows.map((r) => {
        const E = edits[r.key];
        if (!E) return r;
        const out = Object.assign({}, r, { edit: E });
        if (r.spec) return out;
        const own = r.lines.map((ln, i) => Object.assign({}, ln, { id: `${r.key}#${i}` })).filter(ln => !(E.hide || []).includes(ln.id));
        const over = (E.over || []).map((id, j) => {
          const ln = lineById(mission, id, D.relabel);
          return ln && Object.assign({}, ln.line, { id, over: true, color: OVER_COL[j % OVER_COL.length], label: ln.line.label, unit: ln.kind.unit, logSrc: !!ln.kind.log, axis2: ln.kind.unit !== r.unit });
        }).filter(Boolean);
        out.lines = own.concat(over);
        if (E.logY != null) out.log = E.logY;
        return out;
      });
      // An `optional` line whose data this window does not have is neither drawn nor named in the legend, and the
      // row takes its title without it (Solar Orbiter's RPW density, which ends in April 2025)
      rows = rows.map((r) => {
        if (r.spec || !r.lines.some(ln => ln.optional)) return r;
        const lines = r.lines.filter(ln => !ln.optional || (D.sv[ln.ds] && D.sv[ln.ds].t.length > 0));
        if (!lines.length || lines.length === r.lines.length) return r;
        return Object.assign({}, r, { lines }, r.titleAlone ? { title: r.titleAlone } : {});
      });
      unseen = rows.filter(r => r.unseen && r.lines.length);
      rows = rows.filter(r => !r.unseen);
      const R = cfg.lmn ? cfg.lmn.R : null;
      const cvr = LIVE && mission === "mms" && D0.craft && D0.craft[D0.n] ? D0.craft[D0.n].coverage || null : null, tier = D.tier || "native";
      barOn = !!(cfg.coverage && mission === "mms" && (D0.bu || (cvr && ((cvr.burst && cvr.burst.length) || (cvr.fast && cvr.fast.length)))));
      L = layout(ctx, w, h, rows);
      L.yOf = []; L.acc = []; L.yOf2 = []; L.D = D; L.R = R; L.a = a; L.b = b;   // the tier, frame and span drawn, for table()
      L.unseen = unseen.map(row => ({ row, accs: row.lines.map(line => accessor(line, R, row.key)), rrs: row.lines.map(line => runs(D, line.ds, a, b, true)) }));
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
      const Pl = L.plot, xOf = (t) => Pl.x + (t - a) / (b - a) * Pl.w;
      info = { burst: null, e: null };
      const u = 1 / (cfg.fs || 1);                         // one of Helios's unscaled points
      if (cfg.title) rich(ctx, cfg.title, Pl.x + Pl.w / 2, barOn ? 10 : L.top / 2, { size: 13, weight: 600, align: "center", color: "#000" });
      const by = L.top - 8 * u, bh = 3.5 * u, by2 = by + bh + 1.5 * u;   // the rate bars: fast, and burst under it
      if (barOn) {
        // The data-rate bars across the top (MMSStackPlot.drawRateBar): red where the probe was in fast survey, green
        // where it took burst — solid where this figure draws burst at burst resolution, hatched where it holds burst
        // averaged, or knows of burst it has not fetched (BurstBarState). Live, both rows are CDAWeb's file lists.
        const X0 = Pl.x, X1 = Pl.x + Pl.w, cx = (t) => Math.min(X1, Math.max(X0, xOf(t)));
        const fast = cvr && cvr.fast ? cvr.fast : fastSegs(D0.sv.des);
        ctx.fillStyle = H_RED;
        for (const [s0, e0] of fast) if (e0 > a && s0 < b) ctx.fillRect(cx(s0), by, cx(e0) - cx(s0), bh);
        const loaded = D0.bu ? D0.segs.des || [] : [], all = cvr && cvr.burst ? cvr.burst : loaded;
        // (a file's span and its samples' differ by a few seconds at each end: the loaded stretches reach 5 s further,
        // and a hatched sliver under 3 s is not one)
        const shown = tier === "native" ? loaded.map(([s0, e0]) => [s0 - 5, e0 + 5]) : [], solid = ivIntersect(all, shown), hatched = ivSubtract(all, shown).filter(([s0, e0]) => e0 - s0 >= 3);
        ctx.fillStyle = H_GREEN;
        for (const [s0, e0] of solid) if (e0 > a && s0 < b) ctx.fillRect(cx(s0), by2, cx(e0) - cx(s0), bh);
        for (const [s0, e0] of hatched) if (e0 > a && s0 < b) burstHatch(ctx, cx(s0), by2, cx(e0) - cx(s0), bh);
        rich(ctx, "Fast", X1 + 4 * u, by + bh / 2, { size: 6.5 * u, weight: 600, color: H_RED });
        const bw = rich(ctx, "Burst", X1 + 4 * u, by2 + bh / 2, { size: 6.5 * u, weight: 600, color: H_GREEN });
        const pending = ivIntersect(hatched, [[a, b]]);
        if (LIVE && pending.length) {
          const fetched = SRC.burstHalf ? [D.m.event.crossing - SRC.burstHalf, D.m.event.crossing + SRC.burstHalf] : null;
          info.burst = { x: X1 + 4 + bw + 9, y: by2 + bh / 2, tier, pending, fetched, beyond: fetched ? ivSubtract(pending, [fetched]) : [], keys: rows.map(r => r.key) };
        }
      }
      // one unit for a run of adjacent spectrograms that share it, centered on the run (Helios, 2026-09-10)
      const unitOf = (r) => (r.spec && !L.narrow ? r.cbar || (r.spec === "esp" && mission === "c4" ? "keV/cm²-s-sr-keV" : "eV/cm²-sr-eV-s") : null);
      const sharedUnit = new Set(), unitRuns = [];
      for (let i0 = 0; i0 < L.rows.length; i0++) {
        const un = unitOf(L.rows[i0].row);
        if (!un) continue;
        let i1 = i0;
        while (i1 + 1 < L.rows.length && unitOf(L.rows[i1 + 1].row) === un) i1++;
        if (i1 > i0) { for (let k = i0; k <= i1; k++) sharedUnit.add(k); unitRuns.push([un, (L.rows[i0].y + L.rows[i1].y + L.rows[i1].h) / 2]); }
        i0 = i1;
      }
      const tk = heliosTicks(a, b, Pl.w);
      // OMNI: which of its versions the rows on show have in the window. Only with both of them are HRO's minutes set apart.
      const om = D.sv.omni && D.sv.omni.drawn ? D.sv.omni : null, omKeys = om ? rows.flatMap(r => (r.lines || []).filter(ln => ln.ds === "omni").map(ln => ln.name)) : [];
      versions = om ? om.drawn(omKeys, a, b) : null;
      const twoTone = (ln) => !!versions && versions.one && versions.two && ln.ds === "omni" && ln.name !== "pcn" && om.drawn([ln.name], a, b).one;
      for (const Rw of L.rows) {
        const r = Rw.row;
        if (r.spec && !(D.sv[r.spec] && D.erange[r.spec])) {      // an on-demand spectrogram still on its way
          if (r.lazy && mission === "mms" && !(D.lazyDone && D.lazyDone[r.lazy])) fetchingBar(ctx, Rw, r.lazy, D.n);
          else rich(ctx, "no data", Rw.x + Rw.w / 2, Rw.y + Rw.h / 2, { size: 9, align: "center", color: "rgba(0,0,0,0.55)" });
          L.yOf.push(null); L.acc.push(null); L.yOf2.push(null);
        } else if (r.spec) {
          Rw.specD = D.tier === "survey" ? D : D0;          // the records the spectrogram is drawn from, for table()
          const win = specRange(D, r.spec, r.range, a, b, true), E = r.edit;
          if (E && E.zLo != null) win[0] = E.zLo;
          if (E && E.zHi != null) win[1] = E.zHi;
          if (win[1] <= win[0]) win[1] = win[0] + 1;
          spectrogram(ctx, Rw, a, b, D.tier === "survey" ? D : D0, r.spec, true, dpr, LIVE ? win : null);   // the electrons' spectra keep their cadence
          energyAxisH(ctx, Rw, D.erange[r.spec], u);
          colorbarH(ctx, Rw, win, sharedUnit.has(Rw.k) ? null : unitOf(r), u);
          L.yOf.push(null); L.acc.push(null); L.yOf2.push(null);
        } else {
          if (r.lazy && LIVE && mission === "mms" && !(D.lazyDone && D.lazyDone[r.lazy])) fetchingBar(ctx, Rw, r.lazy, D.n);
          let lo = Infinity, hi = -Infinity;
          const accs = r.lines.map(line => accessor(line, R, r.key)), rrs = r.lines.map(line => runs(D, line.ds, a, b, true));
          Rw.accs = accs; Rw.rrs = rrs;                     // the values as drawn, for table()
          const lg = (acc) => (S) => { const f = acc(S); return f && ((i) => { const v = f(i); return v > 0 ? Math.log10(v) : NaN; }); };
          accs.forEach((acc, i) => { if (!r.lines[i].axis2) [lo, hi] = extent(rrs[i], r.log ? lg(acc) : acc, lo, hi, a, b); });
          if (!isFinite(lo)) { lo = -1; hi = 1; }
          if (r.log) { lo = Math.floor(lo + 1e-9); hi = Math.ceil(hi - 1e-9); if (hi - lo < 1) hi = lo + 1; }   // log rows: whole decades
          if (r.yRange) [lo, hi] = r.yRange;
          if (r.zero && !r.log) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
          const padY = r.log ? 0 : (hi - lo) * 0.08 || 1;
          lo -= padY; hi += padY;
          if (r.pct) {                                       // GeoIndicesPanelView.machRange: p1 (≤ 1) … p99 in view, padded 8 %, ≥ 0
            const v = [];
            accs.forEach((acc, i) => { for (const [S, i0, i1] of rrs[i]) { const f = acc(S); if (f) for (let j = Math.max(0, i0); j < Math.min(S.t.length, i1); j++) { const x = f(j); if (isFinite(x) && x > 0 && S.t[j] >= a && S.t[j] <= b) v.push(x); } } });
            v.sort((p, q) => p - q);
            if (v.length > 4) {
              const p1 = Math.min(v[Math.floor(v.length * 0.01)], 1), p99 = v[Math.min(Math.floor(v.length * 0.99), v.length - 1)];
              if (p99 > p1) { const pd = (p99 - p1) * 0.08; lo = Math.max(0, p1 - pd); hi = p99 + pd; }
            }
          }
          const E = r.edit;                                 // limits set in the editor (absolute values, also on a log axis)
          if (E && E.yLo != null && (!r.log || E.yLo > 0)) lo = r.log ? Math.log10(E.yLo) : E.yLo;
          if (E && E.yHi != null && (!r.log || E.yHi > 0)) hi = r.log ? Math.log10(E.yHi) : E.yHi;
          if (!(hi > lo)) hi = lo + 1;
          const yLin = (v) => Rw.y + Rw.h - (v - lo) / (hi - lo) * Rw.h;
          const yOf = r.log ? (v) => (v > 0 ? yLin(Math.log10(v)) : NaN) : yLin;
          L.yOf.push(yOf); L.acc.push(accs);
          // the overplots in another unit: their own range on a right-hand axis, labeled inside the frame
          let yOf2 = null;
          const ax2 = r.lines.map((ln, i) => (ln.axis2 ? i : -1)).filter(i => i >= 0);
          if (ax2.length) {
            const log2 = ax2.every(i => r.lines[i].logSrc);
            let l2 = Infinity, h2 = -Infinity;
            for (const i of ax2) [l2, h2] = extent(rrs[i], log2 ? lg(accs[i]) : accs[i], l2, h2, a, b);
            if (!isFinite(l2)) { l2 = -1; h2 = 1; }
            if (log2) { l2 = Math.floor(l2 + 1e-9); h2 = Math.ceil(h2 - 1e-9); if (h2 - l2 < 1) h2 = l2 + 1; }
            else { const p2 = (h2 - l2) * 0.08 || 1; l2 -= p2; h2 += p2; }
            const y2 = (v) => Rw.y + Rw.h - (v - l2) / (h2 - l2) * Rw.h;
            yOf2 = log2 ? (v) => (v > 0 ? y2(Math.log10(v)) : NaN) : y2;
            const col2 = r.lines[ax2[0]].color;
            for (const v of log2 ? Array.from({ length: h2 - l2 + 1 }, (_, k) => l2 + k) : nice(l2, h2, Rw.h > 70 ? 4 : 3)) {
              const y = y2(v);
              if (y < Rw.y + 6 || y > Rw.y + Rw.h - 4) continue;
              ctx.fillStyle = col2; ctx.fillRect(Rw.x + Rw.w - 4, Math.round(y), 4, 1);
              rich(ctx, log2 ? `10^{${v}}` : String(+v.toPrecision(4)), Rw.x + Rw.w - 6, y, { size: 9, align: "right", color: col2 });
            }
            rich(ctx, r.lines[ax2[0]].unit || "", Rw.x + Rw.w - 6, Rw.y + Rw.h - 8, { size: 9, align: "right", color: col2 });
          }
          L.yOf2.push(yOf2);
          if (r.zero && lo < 0 && hi > 0) {                 // the zero line, under the traces
            ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "rgba(128,128,128,0.55)"; ctx.lineWidth = 0.5 * u;
            ctx.beginPath(); ctx.moveTo(Rw.x, yOf(0)); ctx.lineTo(Rw.x + Rw.w, yOf(0)); ctx.stroke(); ctx.restore();
          }
          // the left axis: a tick inside the frame and its number, three or so to a row; a log row's whole decades
          const kDec = r.log ? Math.max(1, Math.ceil(11 / (Rw.h / Math.max(hi - lo, 1e-9)))) : 1;
          const ticks = r.log ? Array.from({ length: hi - lo + 1 }, (_, k) => lo + k).filter(v => v % kDec === 0) : niceTicksH(lo, hi, Math.min(Math.max(2, Math.floor(Rw.h / 13)), 3));
          const tStep = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 0;
          ctx.fillStyle = "#000";
          for (const v of ticks) {
            const y = yLin(v);
            if (y < Rw.y - 1 || y > Rw.y + Rw.h + 1) continue;
            ctx.fillRect(Rw.x, y - 0.3 * u, 3 * u, 0.6 * u);
            axisNumber(ctx, r.log ? `10^{${v}}` : tickText(v, tStep), Rw, y, u);
          }
          const bandsOf = r.lines[0] && r.lines[0].bands;
          for (const [v, color] of bandsOf || []) {          // faint band thresholds, so the colors read as tiers
            if (!(v > 0)) continue;
            const y = yLin(v);
            if (y < Rw.y || y > Rw.y + Rw.h) continue;
            ctx.save(); ctx.globalAlpha = 0.3; ctx.setLineDash([3, 3]); ctx.strokeStyle = color; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.moveTo(Rw.x, y); ctx.lineTo(Rw.x + Rw.w, y); ctx.stroke(); ctx.restore();
          }
          const named = [];
          for (const [v, color, label] of r.guides || []) {     // fixed guide levels (GOES flare classes), dashed
            const y = yLin(v);
            if (y < Rw.y || y > Rw.y + Rw.h) continue;
            ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Rw.x, y); ctx.lineTo(Rw.x + Rw.w, y); ctx.stroke(); ctx.restore();
            // named over the line; under it where the name would leave the row, or lie on another's name or line; else not at all
            const free = (c) => c - 4 >= Rw.y && c + 4 <= Rw.y + Rw.h && !named.some(q => Math.abs(q - c) < 11);
            const at = [y - 7, y + 7].find(c => free(c) && !r.guides.some(([u]) => u !== v && Math.abs(yLin(u) - c) < 3)) ?? [y - 7].find(free);
            if (at === undefined) continue;
            named.push(at);
            rich(ctx, label, Rw.x + 4, at, { size: 10, weight: 600, color });
          }
          const two = r.lines.map(twoTone);
          r.lines.forEach((line, i) => line.bands ? strokeBands(ctx, Rw, a, b, rrs[i], accs[i], yOf, line.bands)
                                                  : two[i] ? strokeVersions(ctx, Rw, a, b, rrs[i], accs[i], line.axis2 ? yOf2 : yOf, line, 0.9 * u)
                                                  : stroke(ctx, Rw, a, b, rrs[i], accs[i], line.axis2 ? yOf2 : yOf, line.color, 0.9 * u, line.shift));
          // the legend past the frame, centered on the row
          const names = r.lines.map(line => [legendOf(line, R), line.bands ? "#000" : line.color]).concat(two.includes(true) ? [["HRO", HRO_INK]] : []);
          const n = names.length, { lh, size: lf, cols, m } = legendType(n, Rw.h);
          const over = cols > 1 ? Math.max(...names.slice(0, m).map(([str]) => rich(ctx, str, 0, 0, { size: lf, weight: 600, measure: true }))) + 6 : 0;
          names.forEach(([str, color], i) => {
            const x = Rw.x + Rw.w + 7 + (i < m ? 0 : over), y = Rw.y + Rw.h / 2 + (i % m - (m - 1) / 2) * lh, hro = i >= r.lines.length;
            if (hro) { ctx.strokeStyle = HRO_GRAY; ctx.lineWidth = 1.8 * u; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 9, y); ctx.stroke(); }   // HRO's line, before its name
            rich(ctx, str, x + (hro ? 12 : 0), y, { size: lf, weight: 600, color });
          });
        }
        // the row's letter and name, and the time ticks inside its bottom edge
        if (LIVE && mission === "mms" && r.key === "e" && D.sv.efiN && D.sv.efiN.t.length) info.e = { x: Rw.x + Rw.w + 12, y: Rw.y + 9, span: b - a };
        const cy = Rw.y + Rw.h / 2, rowLabel = R && r.comp != null ? r.label.replace(/\{[xyz]\}/, `{${LMN[r.comp]}}`) : r.label;
        rich(ctx, `(${"abcdefghijklmnopqrst"[Rw.k]})`, Rw.x + Rw.w - 13, Rw.y + 9, { size: 10, align: "center", color: "#000" });
        const name = L.narrow ? r.short || rowLabel : rowLabel, two = r.unit && Rw.h >= 26;
        rich(ctx, name, L.labelRight, two ? cy - 6 : cy, { size: 9, align: "right", color: "#000" });
        if (two) rich(ctx, r.unit, L.labelRight, cy + 6, { size: 9, align: "right", color: "#000" });
        const yb = Rw.y + Rw.h;
        ctx.strokeStyle = "#000"; ctx.lineWidth = 0.7; ctx.beginPath();
        for (const t of tk.major) { const x = xOf(t); ctx.moveTo(x, yb); ctx.lineTo(x, yb - 5); }
        ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 0.5; ctx.beginPath();
        for (const t of tk.minor) { const x = xOf(t); ctx.moveTo(x, yb); ctx.lineTo(x, yb - 3); }
        ctx.stroke();
      }
      for (const [un, midY] of unitRuns) cbarUnit(ctx, un, Pl.x + Pl.w + 44, midY);
      // the frames last, over everything, each a crisp black line
      ctx.strokeStyle = "#000"; ctx.lineWidth = u;
      for (const Rw of L.rows) ctx.strokeRect(Rw.x + 0.5 * u, Rw.y + 0.5 * u, Rw.w, Rw.h);
      // the time axis under the last row: a tick and a label at each major, the minors between
      const yb = Pl.y + Pl.h;
      ctx.strokeStyle = "#000"; ctx.lineWidth = 0.6; ctx.beginPath();
      for (const t of tk.major) { const x = xOf(t); ctx.moveTo(x, yb); ctx.lineTo(x, yb + 4); }
      ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 0.5; ctx.beginPath();
      for (const t of tk.minor) { const x = xOf(t); ctx.moveTo(x, yb); ctx.lineTo(x, yb + 2.2); }
      ctx.stroke();
      for (const t of tk.major) {
        const x = xOf(t);
        if (tk.multi) {                                     // over a day the hour alone is ambiguous: the date over it
          const d = new Date(Math.round(T0 + t * 1000));
          rich(ctx, `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`, x, yb + 11, { size: 8, weight: 600, align: "center", color: "#000" });
          rich(ctx, tickClock(t, 60), x, yb + 21, { size: 8, align: "center", color: "#000" });
        } else rich(ctx, tickClock(t, tk.step), x, yb + 13, { size: 9, align: "center", color: "#000" });
      }
      const ymd = (t) => new Date(T0 + t * 1000).toISOString().slice(0, 10);
      rich(ctx, `Time: ${b - a > 86400 ? `${ymd(a)} – ${ymd(b)}` : ymd((a + b) / 2)}${cfg.lmn ? ` · ${cfg.lmn.label}` : ""}`, Pl.x + Pl.w / 2, h - L.bottom / 2 + 6, { size: 11, align: "center", color: "#000" });
      overlay();
    }

    /** The rows that read B, where the LMN interval's handles go ("Mark interval on B"). */
    const bRows = () => {
      if (!L) return [];
      const on = L.rows.filter(R => (cfg.intervalRows || ["b"]).includes(R.row.key));   // the LMN method's inputs (lmn-panel.js), else B
      return on.length ? on : L.rows.filter(R => R.row.key === "b");
    };
    function overlay() {
      if (!L || !over.clientWidth) return;
      const { ctx, w, h } = sizeCanvas(over), Pl = L.plot, a = app.a, b = app.b;
      ctx.clearRect(0, 0, w, h);
      const xOf = (t) => Pl.x + (t - a) / (b - a) * Pl.w, clip = (x) => clamp(x, Pl.x, Pl.x + Pl.w);
      // the painted boundary layers: a band down the stack, named at its top
      for (const band of cfg.bands) {
        if (band.b < a || band.a > b) continue;
        const rg = REGION[band.kind], x0 = clip(xOf(band.a)), x1 = clip(xOf(band.b));
        ctx.fillStyle = hexA(rg.color, 0.13); ctx.fillRect(x0, Pl.y, x1 - x0, Pl.h);
        ctx.fillStyle = hexA(rg.color, 0.8); ctx.fillRect(x0, Pl.y, x1 - x0, 3);
        if (x1 - x0 > 26) rich(ctx, rg.short, (x0 + x1) / 2, Pl.y + 10, { size: 9, weight: 700, align: "center", color: rg.color });
      }
      // the LMN calculation interval on B: shaded, with black handles to drag; an applied one as dashed edges
      const iv = cfg.interval;
      if (iv && iv.b > a && iv.a < b) for (const R of bRows()) {
        const x0 = xOf(iv.a), x1 = xOf(iv.b);
        if (iv.live) {
          ctx.fillStyle = "rgba(0,0,0,0.07)"; ctx.fillRect(clip(x0), R.y, clip(x1) - clip(x0), R.h);
          for (const x of [x0, x1]) {
            if (x < Pl.x - 1 || x > Pl.x + Pl.w + 1) continue;
            ctx.fillStyle = "#000"; ctx.fillRect(Math.round(x) - 1, R.y, 2, R.h);
            ctx.fillRect(Math.round(x) - 4, R.y + R.h / 2 - 9, 8, 18);
            ctx.fillStyle = "#fff"; ctx.fillRect(Math.round(x) - 1, R.y + R.h / 2 - 5, 2, 10);
          }
        } else {
          ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = "rgba(0,0,0,0.75)"; ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (const x of [x0, x1]) if (x >= Pl.x && x <= Pl.x + Pl.w) { ctx.moveTo(Math.round(x) + 0.5, R.y); ctx.lineTo(Math.round(x) + 0.5, R.y + R.h); }
          ctx.stroke(); ctx.restore();
        }
      }
      // the edge trim handles (StackEdgeTrimLayer): a grey dashed line and an inward chevron just inside each side;
      // while one is dragged, the part being trimmed away is shaded and the new bound's time shown
      const top = L.rows[0].y, bot = L.rows[L.rows.length - 1].y + L.rows[L.rows.length - 1].h;
      if (!cfg.still) {
      const dashed = (x, color, lw) => { ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke(); ctx.restore(); };
      dashed(Pl.x + 2.5, "rgba(128,128,128,0.5)", 1); dashed(Pl.x + Pl.w - 2.5, "rgba(128,128,128,0.5)", 1);
      rich(ctx, "▸", Pl.x + 6, top + 7, { size: 7, color: "rgba(128,128,128,0.8)", align: "center" });
      rich(ctx, "◂", Pl.x + Pl.w - 6, top + 7, { size: 7, color: "rgba(128,128,128,0.8)", align: "center" });
      if (trim) {
        const x = trim.x;
        ctx.fillStyle = "rgba(128,128,128,0.13)";
        if (trim.left) ctx.fillRect(Pl.x, top, x - Pl.x, bot - top); else ctx.fillRect(x, top, Pl.x + Pl.w - x, bot - top);
        dashed(x, "rgba(128,128,128,0.95)", 1.3);
        const t = a + (x - Pl.x) / Pl.w * (b - a), chip = b - a < 60 ? clock(t, true) : clock(t);
        const cw = rich(ctx, chip, 0, 0, { size: 9, weight: 600, measure: true }) + 8, cx = clamp(x, Pl.x + cw / 2, Pl.x + Pl.w - cw / 2);
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(cx - cw / 2, top + 14, cw, 14, 3) : ctx.rect(cx - cw / 2, top + 14, cw, 14);
        ctx.fillStyle = "rgba(255,255,255,0.95)"; ctx.fill(); ctx.lineWidth = 0.6; ctx.strokeStyle = "rgba(128,128,128,0.7)"; ctx.stroke();
        rich(ctx, chip, cx, top + 21, { size: 9, weight: 600, align: "center", color: "#000" });
      }
      }
      // the VDF cuts' times, numbered, as Helios marks them on the figure
      for (const [k, m] of cfg.marks.entries()) {
        if (m.t < a || m.t > b) continue;
        const x = Math.round(xOf(m.t)) + 0.5;
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = m.color; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(x, Pl.y); ctx.lineTo(x, Pl.y + Pl.h); ctx.stroke(); ctx.restore();
        if (m.plain) { if (m.label) { const o = { size: 8.5, weight: 600, color: m.color }, left = x + 3 + rich(ctx, m.label, 0, 0, { ...o, measure: true }) > Pl.x + Pl.w - 22; rich(ctx, m.label, left ? x - 3 : x + 3, Pl.y + 7, { ...o, align: left ? "right" : "left" }); } continue; }   // the Now panel's "now"
        ctx.beginPath(); ctx.arc(x, Pl.y - 1, 7, 0, Math.PI * 2); ctx.fillStyle = m.color; ctx.fill();
        rich(ctx, m.label || String(k + 1), x, Pl.y - 1, { size: 9.5, weight: 700, align: "center", color: "#fff" });
      }
      if (cfg.still) return;
      if (app.sel) {
        const [s, e] = app.sel, x0 = Math.min(xOf(s), xOf(e)), x1 = Math.max(xOf(s), xOf(e)), c = cfg.paint ? REGION[cfg.paint].color : ORANGE;
        ctx.fillStyle = hexA(c, 0.16); ctx.fillRect(x0, Pl.y, x1 - x0, Pl.h);
        ctx.strokeStyle = c; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, Pl.y + 0.5, x1 - x0 - 1, Pl.h - 1);
      }
      if (trim || !cfg.tracker || cfg.marks.length || app.hover === null || app.hover < a || app.hover > b) return;
      // Helios's tracker: a dashed line down the stack, a dot on each trace, each line panel's values in a chip at its
      // top beside the line (the spectrograms get none), and the time in a chip under the axis
      const t = app.hover, x = Math.round(xOf(t)) + 0.5, first = L.rows[0], last = L.rows[L.rows.length - 1];
      ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(x, first.y); ctx.lineTo(x, last.y + last.h); ctx.stroke(); ctx.restore();
      const fs = 9.5, rowH = 11.5, padX = 4.5, padY = 3, gap = 6;
      L.rows.forEach((R, k) => {
        const yOf = L.yOf[k];
        if (!yOf) return;
        const chip = [];
        R.row.lines.forEach((line, li) => {
          const rec = shownAt(D, line.ds, t, R.rrs[li], (b - a) / Pl.w);
          if (!rec) return;
          const f = L.acc[k][li](rec[0]), v = f ? f(rec[1]) : NaN;
          if (!isFinite(v)) return;
          const y = (line.axis2 && L.yOf2[k] ? L.yOf2[k] : yOf)(v);
          if (y >= R.y && y <= R.y + R.h) {
            ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fillStyle = line.color; ctx.fill();
            ctx.lineWidth = 0.6; ctx.strokeStyle = "#fff"; ctx.stroke();
          }
          chip.push([`${legendOf(line, cfg.lmn)} ${fmtVal(v)}${rec[0].from && rec[0].from(line.name, rec[1]) === "HRO" ? " · HRO" : ""}`, line.color]);
        });
        if (!chip.length) return;
        const bw = Math.max(...chip.map(([str]) => rich(ctx, str, 0, 0, { size: fs, weight: 600, measure: true }))) + 2 * padX;
        const bh = chip.length * rowH + 2 * padY;
        const bx = x + gap + bw <= R.x + R.w - 2 ? x + gap : x - bw - gap, by = R.y + 2;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 2.5) : ctx.rect(bx, by, bw, bh);
        ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.fill();
        ctx.lineWidth = 0.5; ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.stroke();
        chip.forEach(([str, color], i) => rich(ctx, str, bx + padX, by + padY + rowH * (i + 0.5), { size: fs, weight: 600, color }));
      });
      const stampTxt = b - a < 60 ? clock(t, true) : clock(t), cy = last.y + last.h + 13;
      const cw = rich(ctx, stampTxt, 0, 0, { size: 10, weight: 600, measure: true }) + 9;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - cw / 2, cy - 7.5, cw, 15, 3) : ctx.rect(x - cw / 2, cy - 7.5, cw, 15);
      ctx.fillStyle = "rgba(255,255,255,0.94)"; ctx.fill();
      ctx.lineWidth = 0.6; ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.stroke();
      rich(ctx, stampTxt, x, cy, { size: 10, weight: 600, align: "center", color: "#000" });
    }

    // hover; drag a side's trim handle (or across the figure) to zoom, or across it to paint a region while one is picked;
    // double-click to go back. A cut's numbered line and the LMN interval's handles drag along the figure.
    let drag = null, grab = null, trim = null;
    const tAt = (e) => {
      const r = over.getBoundingClientRect(), x = e.clientX - r.left, Pl = L.plot;
      return { x, y: e.clientY - r.top, t: app.a + (x - Pl.x) / Pl.w * (app.b - app.a), inside: x >= Pl.x && x <= Pl.x + Pl.w, wide: e.pointerType === "touch" ? 2.4 : 1 };   // (wide: a finger takes hold from farther off)
    };
    const xAt = (t) => L.plot.x + (t - app.a) / (app.b - app.a) * L.plot.w;
    const markNear = (p) => cfg.marks.findIndex(m => Math.abs(xAt(m.t) - p.x) < 6 * p.wide);
    const handleNear = (p) => {
      const iv = cfg.interval;
      if (!iv || !iv.live || !bRows().some(R => p.y >= R.y && p.y <= R.y + R.h)) return null;
      return Math.abs(xAt(iv.a) - p.x) < 7 * p.wide ? "a" : Math.abs(xAt(iv.b) - p.x) < 7 * p.wide ? "b" : null;
    };
    /** Over a trim strip, 12 pt wide inside each side of the stack: "left", "right" or null. */
    const stripNear = (p) => {
      const Pl = L.plot, top = L.rows[0].y, bot = L.rows[L.rows.length - 1].y + L.rows[L.rows.length - 1].h;
      if (p.y < top || p.y > bot) return null;
      return p.x >= Pl.x && p.x <= Pl.x + 12 ? "left" : p.x >= Pl.x + Pl.w - 12 && p.x <= Pl.x + Pl.w ? "right" : null;
    };
    const trimX = (x, left) => { const Pl = L.plot; return left ? clamp(x, Pl.x, Pl.x + Pl.w - 30) : clamp(x, Pl.x + 30, Pl.x + Pl.w); };
    over.addEventListener("pointermove", (e) => {
      if (!L) return;
      const p = tAt(e), t = clamp(p.t, app.a, app.b);
      if (grab) {
        if (grab.mark !== undefined) cfg.onMark && cfg.onMark(grab.mark, t);
        else if (grab.edge === "a") cfg.onInterval(Math.min(t, cfg.interval.b - 0.01), cfg.interval.b);
        else cfg.onInterval(cfg.interval.a, Math.max(t, cfg.interval.a + 0.01));
        return;
      }
      if (trim) { trim.x = trimX(p.x, trim.left); overlay(); return; }
      over.style.cursor = drag === null && (markNear(p) >= 0 || handleNear(p) || stripNear(p)) ? "ew-resize" : cfg.paint ? "copy" : "";
      if (drag !== null) app.sel = [drag, t];
      app.setHover(p.inside ? p.t : null, p.y);
    });
    over.addEventListener("pointerleave", (e) => { if (drag === null && !grab && e.pointerType !== "touch") app.setHover(null, null); });   // (a finger leaves after every touch: what it read stays)
    over.addEventListener("pointerdown", (e) => {
      if (!L || e.button !== 0) return;
      const p = tAt(e);
      if (!p.inside) { if (e.pointerType === "touch") app.setHover(null, null); return; }   // (a tap beside the plot puts the values away)
      over.setPointerCapture(e.pointerId);
      const edge = handleNear(p);
      if (edge) { grab = { edge }; return; }
      const k = markNear(p);
      if (k >= 0) { grab = { mark: k }; return; }
      const side = !cfg.paint && stripNear(p);
      if (side) { trim = { left: side === "left", x: trimX(p.x, side === "left") }; app.setHover(null, null); overlay(); return; }
      drag = p.t; app.sel = null;
    });
    const end = (e) => {
      if (grab) { grab = null; return; }
      if (trim) {                                         // the window up to where the edge was dropped, 50 ms at least
        const t = app.a + (trim.x - L.plot.x) / L.plot.w * (app.b - app.a), left = trim.left;
        trim = null;
        if (left) app.setFocus(Math.min(t, app.b - 0.05), app.b); else app.setFocus(app.a, Math.max(t, app.a + 0.05));
        return;
      }
      if (drag === null) return;
      const p = tAt(e), s = Math.min(drag, clamp(p.t, app.a, app.b)), en = Math.max(drag, clamp(p.t, app.a, app.b)), wide = (en - s) / (app.b - app.a) * L.plot.w >= (e.pointerType === "touch" ? 14 : 6);
      drag = null; app.sel = null;
      if (!wide && e.pointerType === "touch" && p.inside) app.setHover(p.t, p.y);        // (a tap reads the values there, and they stay)
      if (wide && cfg.paint) cfg.onPaint(cfg.paint, s, en);
      else if (wide) app.setFocus(s, en);
      else overlay();
    };
    over.addEventListener("pointerup", end);
    over.addEventListener("pointercancel", () => { drag = null; grab = null; trim = null; app.sel = null; if (app.hover !== null) app.setHover(null, null); overlay(); });
    over.addEventListener("dblclick", () => app.setFocus(...app.home));
    /** The subplot under a y on the figure (for the editor), with its letter. */
    const rowAt = (y) => { const R = L && L.rows.find(R => y >= R.y && y <= R.y + R.h); return R ? Object.assign({ letter: "abcdefghijklmnopqrst"[R.k] }, R.row) : null; };
    /** The archive's own warnings (ESA's, for Cluster's PEACE) that meet the span last drawn, where the figure has a row of
     *  that instrument's data: its spectrogram ("esp") or its moments ("des"). */
    function warnings() {
      const all = ((D0.craft && D0.craft[D0.n]) || {}).warnings || [];
      if (!all.length || !L || !L.rows.some(({ row }) => row.spec === "esp" || (row.lines || []).some(ln => ln.ds === "des"))) return [];
      return all.filter(w => w.unread || (w.from <= L.b && w.to >= L.a)).sort((p, q) => (p.from ?? Infinity) - (q.from ?? Infinity));
    }
    /** How many FPI records in the span last drawn hold no moment (hso-live.js noMoment): { des: [of them, all], dis }. */
    function momentless() {
      const out = {};
      if (L) for (const ds of ["des", "dis"]) {
        let k = 0, all = 0;
        for (const [S, i0, i1] of runs(D0, ds, L.a, L.b, L.D.tier !== "survey")) if (S.none) for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) if (S.t[i] >= L.a && S.t[i] <= L.b) { all++; k += S.none[i]; }
        out[ds] = [k, all];
      }
      return out;
    }
    /** The numbers behind the last draw, row by row (Helios's PlottedSnapshot, for Save Data as CSV): each line's records
     *  in the span, after the window's corrections and LMN frame and at the tier drawn; each spectrogram's records with
     *  their own energy table. Rows still loading or with no data come back as { title, missing: true }, a spectrogram
     *  drawn only from a record whose own time lies outside the span as { title, held: true }; `held` beside its records
     *  says that such a one is drawn too. The rows that are not drawn, as no value of theirs is above 0 on a log axis, come last:
     *  { …, unseen: true }. (Where nothing else is chosen the empty frame of one stands in the figure, in its place.) So are the products that are 0 in all of the loaded data (hso-live.js orZeros): all of them, as the reader
     *  can neither choose nor leave out what has no row in the figure and none to pick under Plot selection. `more`: the keys of spectrograms
     *  that have no row in the figure, as none of their samples has energies (hso-live.js, THEMIS's `bare`): their samples are counted. */
    function table(more = []) {
      if (!L) return null;
      // of the records in the span: the sets that were moved from the archive's tag to their middle (id → seconds), and what is to be said of a source
      const a = L.a, b = L.b, R = L.R, out = [], moved = new Map(), says = new Set();
      const zeros = Object.entries(((D0.craft && D0.craft[D0.n]) || {}).zeros || {}).map(([key, z]) => {
        const row = Object.assign({ key }, kindOf(cfg.mission, key), z.row, { unseen: true }), E = (cfg.edits || {})[key] || {}, Dz = { sv: z.sets, segs: {} };
        if (row.spec) return { row, specD: Dz };
        if (E.logY != null) row.log = E.logY;
        row.lines = row.lines.filter((_, i) => !(E.hide || []).includes(`${key}#${i}`));
        return { row, accs: row.lines.map(line => accessor(line, R, key)), rrs: row.lines.map(line => runs(Dz, line.ds, a, b, false)) };
      }).filter(({ row, specD, accs, rrs }) => {             // (with something in the span)
        const inSpan = (S, f) => S.t.some((t, i) => t >= a && t <= b && (!f || isFinite(f(i))));
        return specD ? inSpan(specD.sv[row.spec]) : accs.some((acc, k) => rrs[k].some(([S]) => acc(S) && inSpan(S, acc(S))));
      });
      for (const Rw of L.rows.filter(({ row }) => !zeros.some(z => z.row.key === row.key)).concat(L.unseen || [], zeros, more.filter(q => !L.rows.some(({ row }) => row.key === q)).map(q => ({ row: Object.assign({}, kindOf(cfg.mission, q), D0.relabel && D0.relabel[q]) })))) {
        const r = Rw.row, label = R && r.comp != null ? r.label.replace(/\{[xyz]\}/, `{${LMN[r.comp]}}`) : r.label;
        const title = plainText(label), unit = plainText(String(r.unit || "").replace(/^\((.*)\)$/, "$1"));
        if (r.spec) {
          const Dsp = Rw.specD;
          if (!Dsp) {
            const B = (((D0.craft && D0.craft[D0.n]) || {}).bare || {})[r.spec], undrawn = [0, 0, 0, 0];   // (THEMIS: none of its samples is drawn, hso-live.js)
            if (B) B.t.forEach((t, i) => { if (t >= a && t <= b) undrawn[B.why[i]]++; });
            out.push(undrawn[1] + undrawn[2] ? { title, spec: [], undrawn, waits: B.waits } : { title, missing: true }); continue;
          }
          const groups = new Map(), undrawn = [0, 0, 0, 0], table = {};   // THEMIS: its samples that are not drawn, by the reason (S.why), and ESA's that are not at their own energies, by what became of these (S.ownIs)
          let coded = false, held = false, waits = false, bins = null;   // bins: PEACE's values, and those of them whose mean lacks some pitch-angle bins (S.share). held: drawn here from a record whose tag lies outside the span
          for (const [S, i0, i1] of runs(Dsp, r.spec, a, b, true)) {
            const nc = S.cols.spec, n2 = S.cols.etab || nc, store = S.store || (D0.m && (D0.m.spectra[r.range] || D0.m.spectra.dis).log10) || [0, 1];
            for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) {
              const inside = S.t[i] >= a && S.t[i] <= b;
              if (S.sweeps && !S.tabled[i]) { if (inside) { undrawn[S.why[i]]++; waits = S.ownIs === "waits"; } continue; }   // THEMIS: no energies are known, and nothing is drawn
              if (!inside) { held = held || (!!S.begin && S.begin[i] < b && S.until[i] > a); continue; }
              const e = S.eidx ? S.eidx[i] : 0, nr = Math.min(nc, S.etabN ? S.etabN[e] : n2), en = Array.from(S.etab.subarray(e * n2, e * n2 + nr)), key = `${S.sweeps && S.sweeps[e] === "own" ? "own" : ""}${en}`;
              if (S.ownIs && S.sweeps[e] !== "own") table[S.ownIs] = (table[S.ownIs] || 0) + 1;
              let g = groups.get(key);
              if (!g) groups.set(key, g = { energies: en, t: [], rows: [], sweep: S.sweeps ? S.sweeps[e] : "", unsure: 0, share: S.share ? [] : null, pitches: S.pitches });
              const row = new Array(nr);
              for (let j = 0; j < nr; j++) {
                if (S.specLog) { const l = S.specLog[i * nc + j]; row[j] = 10 ** l; }   // −∞ is a flux of 0, NaN a missing one
                else { const v = S.spec[i * nc + j]; row[j] = v ? 10 ** (store[0] + (v - 1) / 254 * (store[1] - store[0])) : NaN; coded = true; }
                if (S.share && !isNaN(row[j])) { bins = bins || [0, 0]; bins[0]++; bins[1] += +(S.share[i * nc + j] < 1); }
              }
              g.t.push(S.t[i]); g.rows.push(row); if (S.share) g.share.push(Array.from(S.share.subarray(i * nc, i * nc + nr))); if (S.unsure) g.unsure += S.unsure[i];
            }
          }
          if (held && !groups.size && !(undrawn[1] + undrawn[2])) { out.push({ title, held }); continue; }
          const flux = r.cbar || (r.spec === "esp" && cfg.mission === "c4" ? "keV/cm²-s-sr-keV" : "eV/cm²-sr-eV-s");
          out.push({ title, unit: flux, axisUnit: unit, spec: [...groups.values()].filter(g => g.t.length), undrawn, waits, table, coded, filled: !!Rw.filled, bins, about: (((D0.craft && D0.craft[D0.n]) || {}).about || {})[r.spec], held, unseen: !!r.unseen });
          continue;
        }
        if (!Rw.accs) { out.push({ title, missing: true }); continue; }
        const lines = r.lines.map((line, k) => {
          // from: OMNI's version, value by value; src: where the records are from, for the sets that say so (`source`)
          const f0 = Rw.accs[k], t = [], v = [], from = [], src = new Set();
          for (const [S, i0, i1] of Rw.rrs[k]) {
            const f = f0(S);
            if (!f) continue;
            const sh = line.shift ? line.shift(S) : 0, told = S.source || S.moved;
            for (let i = Math.max(0, i0); i < Math.min(S.t.length, i1); i++) {
              const ti = S.t[i] + sh;
              if (ti < a || ti > b) continue;
              t.push(ti); v.push(f(i));
              if (S.from) from.push(isFinite(v[v.length - 1]) ? S.from(line.name, i) : "");
              if (!told) continue;
              const s = Array.isArray(S.source) ? S.source[i] : S.source;
              if (s) src.add(s);
              if (S.says && S.says[s]) says.add(S.says[s]);
              if (S.limits) says.add(S.limits);
              if (S.moved && (!Array.isArray(S.source) || s.endsWith(S.moved[0]))) moved.set(...S.moved);
            }
          }
          return { from: from.length ? from : null, src: [...src], name: plainText(legendOf(line, R)), unit: line.over ? plainText(String(line.unit || "").replace(/^\((.*)\)$/, "$1")) : unit, t, v };
        });
        out.push({ title, unit, lines, unseen: !!r.unseen || (!!r.zeros && !r.lines.some(l => l.over)), linear: !r.log, fpiJ: cfg.mission === "mms" && /^(jfpi|jpar|jperp|jdotE)$/.test(r.key) });
      }
      const fpi = cfg.mission === "mms" && L.rows.some(({ row: r }) => /^(des|dis)$/.test(r.spec || "") || (r.lines || []).some(l => /^(des|dis)$/.test(l.ds || "")));
      return { a, b, tier: L.D.tier || "native", rows: out, moved: [...moved], says: [...says], fpi };
    }
    return { draw, overlay, cfg, rowAt, /** The press that is down holds a handle, a mark, a trimmed side or a region being painted. */ get holds() { return !!(grab || trim || (drag !== null && cfg.paint)); },
      /** Lets go of what is being dragged, and nothing comes of it. */ letGo() { drag = grab = trim = null; app.sel = null; overlay(); }, table, warnings, momentless, get info() { return info; }, get versions() { return versions; }, get rows() { return L ? L.rows.length : 0; } };
  }

  // ───────────────────────── the Now panel's figures (hso-now.js): drawn by the data windows' own renderer ─────────────────────────
  /** A still figure in `host`, as a data window draws its stack. draw(spec) with spec { a, b (ms), rows: [{ key, title,
   *  label, short, unit, log, yRange, zero, guides, lines: [{ color, label, bands, data: [{ t (ms), v }] }] }],
   *  marks: [{ t (ms), color, label }] }. A row with nothing between a and b is left out, as in a data window. */
  function nowFigure(host) {
    host.innerHTML = `<canvas class="np-fc" role="img"></canvas><canvas class="np-fo" aria-hidden="true"></canvas>`;
    const [cv, over] = host.querySelectorAll("canvas");
    const app = { a: 0, b: 1, home: [0, 1], hover: null, hoverY: null, sel: null, setHover() {}, setFocus() {} };
    const view = { sv: {}, bu: null, segs: {}, erange: {}, relabel: {} };
    let panel = null, spec = null;
    const sec = (ms) => (ms - T0) / 1000;
    function draw(s) {
      if (s) spec = s;
      if (!spec || !host.isConnected || !cv.clientWidth) return;
      const sv = {}, relabel = {};
      for (const r of spec.rows) relabel[r.key] = Object.assign({}, r, { lines: r.lines.map((ln, i) => {
        const ds = `${r.key}_${i}`, pts = (ln.data || []).filter(q => isFinite(q.t) && isFinite(q.v));
        const S = { t: Float64Array.from(pts, q => sec(q.t)), v: Float32Array.from(pts, q => q.v), cols: { t: 1, v: 1 } };
        cadence(S); sv[ds] = S;
        return { ds, name: "v", c: 0, color: ln.color, label: ln.label, bands: ln.bands };
      }) });
      Object.assign(view, { sv, relabel });
      app.a = sec(spec.a); app.b = sec(spec.b); app.home = [app.a, app.b];
      const at = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
      cv.setAttribute("aria-label", `Chart: ${spec.rows.map(r => r.title || r.label).filter(Boolean).join(", ")}, ${at(spec.a)} to ${at(spec.b)} UTC`);
      const marks = (spec.marks || []).map(m => ({ t: sec(m.t), color: m.color, label: m.label, plain: true }));
      if (!panel) panel = Panel(view, app, cv, over, { mission: "now", stack: [], still: true, tracker: false, coverage: false, spintone: false, wordy: true });
      Object.assign(panel.cfg, { stack: spec.rows.map(r => r.key), marks });
      panel.draw();
    }
    new ResizeObserver(() => draw()).observe(host);
    return { draw };
  }
  if (LIVE && SRC.now) {
    MISSIONS.now = { sections: [], stack: [], presets: [] };
    window.HSO_FIGURE = { figure: nowFigure, rich, sizeCanvas, KP_BANDS, COL };
    window.dispatchEvent(new CustomEvent("hso-figure"));
  }

  // ───────────────────────── the VDF cuts, as Helios draws them ─────────────────────────
  // FPICutPipeline for electrons, the app default: a geometric cut (spd_slice2d's geometric mode — every bin painted over
  // its own φ/θ/energy footprint, no interpolation) on a 100 × 100 grid over ±25×10³ km/s, the plane through the
  // spacecraft-frame origin and the axes relabeled by the records' own bulk velocity (pyspedas subtract_bulk), colored
  // 10⁻³¹–10⁻²⁵ s³/cm⁶ on the jet scale with eight log contours; three planes per cut.
  const C_KMS = 299792.458, ME_EV = 510998.95, MP_EV = 938272088.16;
  const speedE = (E, m = ME_EV) => { const r = E / m + 1, b2 = 1 - 1 / (r * r); return C_KMS * (b2 > 0 ? Math.sqrt(b2) : 0); };
  const recDt = (V) => V.dt || 0.03;                          // a record's accumulation: 30 ms DES, 150 ms DIS
  const wrap180 = (d) => { let x = d % 360; if (x > 180) x -= 360; else if (x <= -180) x += 360; return x; };
  /** A record's bins as velocity footprints (GeometricFootprints): energy edges at the midpoints, as speeds; each azimuth
   *  turned 180° from the look direction to the particles' own. */
  function footprints(V, i) {
    const E = V.E.subarray(i * 32, i * 32 + 32), ed = new Float64Array(33);
    for (let k = 1; k < 32; k++) ed[k] = (E[k - 1] + E[k]) / 2;
    ed[0] = Math.max(E[0] - (ed[1] - E[0]), E[0] / 2); ed[32] = E[31] + (E[31] - ed[31]);
    const m = V.sp === "dis" ? MP_EV : ME_EV;
    return { vEdge: Array.from(ed, (x) => speedE(x, m)), phiVel: Array.from(V.PHI.subarray(i * 32, i * 32 + 32), p => (isFinite(p) ? (p + 180) % 360 : NaN)), base: i * 16384 };
  }
  /** The packed index of the bin whose footprint holds the velocity (instrument frame, km/s), or −1. */
  function binOf(F, vx, vy, vz) {
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz), ve = F.vEdge;
    if (!(sp > 0) || sp < ve[0] || sp >= ve[32]) return -1;
    let lo = 0, hi = 32;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ve[mid] <= sp) lo = mid; else hi = mid; }
    const it = clamp(Math.ceil((Math.asin(clamp(vz / sp, -1, 1)) * 180 / Math.PI + 90) / 11.25) - 1, 0, 15);
    const az = Math.atan2(vy, vx) * 180 / Math.PI, pv = F.phiVel;
    let ip = -1;
    if (isFinite(pv[0])) {
      const k = Math.floor(((wrap180(az - pv[0]) + 360 + 5.625) % 360) / 11.25) % 32;
      if (isFinite(pv[k]) && Math.abs(wrap180(az - pv[k])) <= 5.625 + 1e-9) ip = k;
    }
    if (ip < 0) { let bd = 5.625 + 1e-9; for (let k = 0; k < 32; k++) { if (!isFinite(pv[k])) continue; const d = Math.abs(wrap180(az - pv[k])); if (d <= bd) { bd = d; ip = k; } } }
    return ip < 0 ? -1 : F.base + (ip * 16 + it) * 32 + lo;
  }
  /** A bin's f from its 8-bit code: the live stores keep 0 for fill, 1 for a measured zero; the demo's 0 is both. */
  const fOf = (V, q, span) => (V.enc2 ? (q === 0 ? NaN : q === 1 ? 0 : 10 ** (V.lo + (q - 2) / 253 * span)) : (q ? 10 ** (V.lo + (q - 1) / 254 * span) : 0));
  /** One record's cut: f on an n × n grid (row = the second axis, from −vMax up); a measured zero is 0, a velocity
   *  outside the energy table NaN. `rot` (rows) takes the instrument frame to the cut's; `shift` relabels the axes. */
  function cutRecord(V, i, plane, rot, shift, vMax, n) {
    const F = footprints(V, i), out = new Float64Array(n * n).fill(NaN), span = V.hi - V.lo;
    for (let ib = 0; ib < n; ib++) {
      const bb = -vMax + (ib + 0.5) * 2 * vMax / n;
      for (let ia = 0; ia < n; ia++) {
        const aa = -vMax + (ia + 0.5) * 2 * vMax / n;
        const r = plane === 0 ? [aa + shift[0], bb + shift[1], 0] : plane === 1 ? [aa + shift[0], 0, bb + shift[2]] : [0, aa + shift[1], bb + shift[2]];
        const v = rot ? [rot[0][0] * r[0] + rot[1][0] * r[1] + rot[2][0] * r[2], rot[0][1] * r[0] + rot[1][1] * r[1] + rot[2][1] * r[2], rot[0][2] * r[0] + rot[1][2] * r[1] + rot[2][2] * r[2]] : r;
        const k = binOf(F, v[0], v[1], v[2]);
        if (k < 0) continue;
        out[ib * n + ia] = fOf(V, V.D[k], span);
      }
    }
    return out;
  }
  /** ParticleDistribution.gaussianBlur: σ in grid cells, two passes, empty cells left empty. */
  function gaussianBlur(src, n, sigma) {
    const half = Math.max(1, Math.floor(sigma * 3)), ker = [];
    for (let i = -half; i <= half; i++) ker.push(Math.exp(-i * i / (2 * sigma * sigma)));
    const pass = (inp, horiz) => {
      const out = new Float64Array(n * n).fill(NaN);
      for (let ib = 0; ib < n; ib++) for (let ia = 0; ia < n; ia++) {
        if (!isFinite(inp[ib * n + ia])) continue;
        let w = 0, s = 0;
        for (let o = -half; o <= half; o++) {
          const ja = horiz ? ia + o : ia, jb = horiz ? ib : ib + o;
          if (ja < 0 || ja >= n || jb < 0 || jb >= n) continue;
          const v = inp[jb * n + ja];
          if (!isFinite(v)) continue;
          w += ker[o + half]; s += ker[o + half] * v;
        }
        if (w > 0) out[ib * n + ia] = s / w;
      }
      return out;
    };
    return pass(pass(src, true), false);
  }
  /** The records a cut at t draws: the one whose 30 ms accumulation holds t, or the N whose centers are nearest. */
  function recordsAt(V, t, N) {
    const dt = recDt(V);
    if (!V.t.length) return [];
    if (N === 1) {                                          // the record holding t, else the nearest within 0.35 s (Helios)
      const i = lower(V.t, t + 1e-6) - 1;
      if (i >= 0 && t - V.t[i] < dt + 0.0005) return [i];
      const j = V.t.reduce((b, x, k) => (Math.abs(x + dt / 2 - t) < Math.abs(V.t[b] + dt / 2 - t) ? k : b), 0);
      return Math.abs(V.t[j] + dt / 2 - t) <= 0.35 ? [j] : [];
    }
    const lim = (N / 2 + 1) * dt;                            // records farther than that are not this cut's
    return V.t.map((x, i) => [Math.abs(x + dt / 2 - t), i]).filter(p => p[0] <= lim).sort((p, q) => p[0] - q[0]).slice(0, N).map(p => p[1]).sort((p, q) => p - q);
  }
  const mean3 = (arr, recs) => [0, 1, 2].map(c => recs.reduce((s, i) => s + arr[i * 3 + c], 0) / recs.length);
  const LABELS = { dbcs: ["Vx", "Vy", "Vz"], lmn: ["VL", "VM", "VN"], fac: ["V∥", "V⊥1", "V⊥2"] };   // SliceRotation.labels
  /**
   * One electron cut, through FPICutPipeline's steps: the frame (the instrument's DBCS — LMN while the window's LMN frame
   * is on — GSE, GSM, or B-aligned from B and the bulk velocity at the records), the bulk relabeling or the spacecraft
   * frame with the bulk dotted, the geometric cut of each record and their mean, then the Gaussian smoothing.
   * o: { frame, lmn (rows L, M, N in GSE, or null), gsm (GSE → GSM rows), records, subtract, vmax, sigma }.
   */
  function cutFPI(V, t, o) {
    const recs = recordsAt(V, t, o.records);
    if (!recs.length) return null;
    const G = V.dbcsToGSE, noMEC = V.live && !V.mecOK;
    let bulk = mean3(V.V, recs);
    const noV = !bulk.every(isFinite);
    if (noV) bulk = [0, 0, 0];                              // no moment: the spacecraft frame (Helios)
    o = Object.assign({}, o, { subtract: o.subtract && !noV });
    let rot = null, labels = LABELS.dbcs, tag = "DBCS";
    if (noMEC && (o.frame === "gse" || o.frame === "gsm" || (o.frame === "instrument" && o.lmn))) tag = "DBCS (no MEC attitude)";
    else if (o.frame === "instrument" && o.lmn) { rot = mul3(o.lmn, G); labels = LABELS.lmn; tag = "LMN"; }
    else if (o.frame === "gse" || (o.frame === "gsm" && !o.gsm)) { rot = G; tag = "GSE"; }
    else if (o.frame === "gsm") { rot = mul3(o.gsm, G); tag = "GSM"; }
    else if (o.frame === "fac") {
      const b = unit3(mean3(V.B, recs)), c = noV ? [0, 0, 0] : cross3(b, unit3(bulk)), m = Math.hypot(...c);
      if (m > 1e-9) { const cc = c.map(x => x / m); rot = [b, cross3(cc, b), cc]; labels = LABELS.fac; tag = "B-aligned"; }
      else tag = "DBCS (no B or V for B-aligned)";
    }
    const bulkRot = rot ? apply3(rot, bulk) : bulk, n = 100, planes = [[0, 1], [0, 2], [1, 2]];
    if (V.sp === "dis" && o.interp !== "geometric") return cutFPI2D(V, recs, o, rot, labels, tag, bulk, noV);
    const slices = planes.map(([ax, ay], plane) => {
      const per = recs.map(i => cutRecord(V, i, plane, rot, o.subtract ? bulkRot : [0, 0, 0], o.vmax, n));
      let f = per[0];
      if (per.length > 1) {                                 // the records' mean, cell by cell, over those that cover it
        f = new Float64Array(n * n);
        for (let k = 0; k < n * n; k++) { let s = 0, c = 0; for (const g of per) if (isFinite(g[k])) { s += g[k]; c++; } f[k] = c ? s / c : NaN; }
      }
      if (o.sigma > 0) f = gaussianBlur(f, n, o.sigma);
      return { f, n, vMax: o.vmax, labels: [labels[ax], labels[ay]], mark: o.subtract ? null : [bulkRot[ax], bulkRot[ay]] };
    });
    const k = recs.length, ms = Math.round(k * recDt(V) * 1000), note = [tag, o.subtract ? `axes −V(${V.sp === "dis" ? "DIS" : "DES"}), s/c-origin plane` : noV ? "s/c frame (no bulk V)" : "s/c frame", "geometric",
      k === o.records ? (k > 1 ? `${k} rec · ${ms} ms` : null) : `${k}/${o.records} rec · ${ms} ms`].filter(Boolean).join(" · ");
    return { slices, tag, note, start: V.t[recs[0]], end: V.t[recs[k - 1]] + recDt(V) };
  }

  /** pyspedas slice2d_2di + slice2d_smooth: points (a, b, f) → Delaunay-linear on linspace(−max|v|, max|v|, 150)
   *  (cell centers of a grid n/(n−1) wider), smoothed in ITS cells, then sampled onto the display's ±vDisp. */
  function grid2D(xs, ys, fs, smooth, vDisp) {
    const n = 150;
    let ext = 1; for (let j = 0; j < xs.length; j++) ext = Math.max(ext, Math.abs(xs[j]), Math.abs(ys[j]));
    const vg = ext * n / (n - 1), g = slice2dSmooth(interpGrid(xs, ys, fs, n, vg), n, smooth);
    const f = new Float64Array(n * n).fill(NaN), cell = 2 * vg / n;
    for (let ib = 0; ib < n; ib++) for (let ia = 0; ia < n; ia++) {
      const X = -vDisp + (ia + 0.5) * 2 * vDisp / n, Y = -vDisp + (ib + 0.5) * 2 * vDisp / n;
      const ja = Math.floor((X + vg) / cell), jb = Math.floor((Y + vg) / cell);
      if (ja >= 0 && ja < n && jb >= 0 && jb < n) f[ib * n + ia] = g[jb * n + ja];
    }
    return { f, n };
  }
  /** Helios's sliceFPI2D, the ion default (pyspedas interpolation='2d', subtract_bulk=True): every bin of every record
   *  a point at its radial bin center (the mean of its edge speeds) — measured zeros included, fill not; v − V first,
   *  then the frame; kept within ±20° of the plane; the records' points pooled; grid2D with smooth 7. */
  function cutFPI2D(V, recs, o, rot, labels, tag, bulk, noV) {
    const sub = o.subtract ? bulk : [0, 0, 0], slab = Math.sin(20 * Math.PI / 180), span = V.hi - V.lo, P = [[], [], []];
    const lat = Array.from({ length: 16 }, (_, it) => (-84.375 + 11.25 * it) * Math.PI / 180);
    for (const i of recs) {
      const F = footprints(V, i), sp = Array.from({ length: 32 }, (_, e) => (F.vEdge[e] + F.vEdge[e + 1]) / 2);
      for (let ip = 0; ip < 32; ip++) {
        const pv = F.phiVel[ip];
        if (!isFinite(pv)) continue;
        const cp = Math.cos(pv * Math.PI / 180), sn = Math.sin(pv * Math.PI / 180);
        for (let it = 0; it < 16; it++) {
          const cl = Math.cos(lat[it]), sl = Math.sin(lat[it]);
          for (let e = 0; e < 32; e++) {
            const f = fOf(V, V.D[F.base + (ip * 16 + it) * 32 + e], span), v = sp[e];
            if (!isFinite(f) || !isFinite(v)) continue;
            let w = [v * cl * cp - sub[0], v * cl * sn - sub[1], v * sl - sub[2]];
            if (rot) w = apply3(rot, w);
            const mag = Math.hypot(w[0], w[1], w[2]);
            if (!(mag > 0)) continue;
            if (Math.abs(w[2]) <= slab * mag) P[0].push(w[0], w[1], f);
            if (Math.abs(w[1]) <= slab * mag) P[1].push(w[0], w[2], f);
            if (Math.abs(w[0]) <= slab * mag) P[2].push(w[1], w[2], f);
          }
        }
      }
    }
    const vD = o.vmax, sm = o.smooth ?? 7;
    const slices = P.map((pts, pl) => {
      const xs = [], ys = [], fs = [];
      for (let j = 0; j < pts.length; j += 3) { xs.push(pts[j]); ys.push(pts[j + 1]); fs.push(pts[j + 2]); }
      const g = grid2D(xs, ys, fs, sm, vD), [ax, ay] = [[0, 1], [0, 2], [1, 2]][pl];
      const bR = rot ? apply3(rot, bulk) : bulk;
      return { f: g.f, n: g.n, vMax: vD, labels: [labels[ax], labels[ay]], mark: o.subtract || noV ? null : [bR[ax], bR[ay]] };
    });
    const k = recs.length, ms = Math.round(k * recDt(V) * 1000);
    const note = [tag, o.subtract ? "axes −V(DIS)" : noV ? "s/c frame (no bulk V)" : "s/c frame", `±20° slab · 2-D interpolation · smooth ${sm}`,
      k === o.records ? (k > 1 ? `${k} rec pooled · ${ms} ms` : null) : `${k}/${o.records} rec · ${ms} ms`].filter(Boolean).join(" · ");
    return { slices, tag, note, start: V.t[recs[0]], end: V.t[recs[k - 1]] + recDt(V), zLo: -27, zHi: -20 };
  }

  // ───────────────────────── HPCA cuts (Helios's sliceHPCA: pyspedas mms_part_slice2d, interpolation='2d') ─────────────────────────
  // Every bin of the half-spin as a velocity point (zeros included — slice2d_2di triangulates them), kept when within the
  // species' slab half-angle of the plane, the bulk velocity subtracted; a Delaunay triangulation, linear interpolation
  // onto a 150² grid over the points' own extent, then slice2d_smooth (σ = ln w − 0.25 cells, NaN propagates).
  const DEG = Math.PI / 180;
  const HPCA_RECIPE = { H: { theta: 20, smooth: 5, vMax: 1500, zLo: -28, zHi: -19, m: 1.04535e-2, name: "H⁺" },
                        He: { theta: 20, smooth: 15, vMax: 1500, zLo: -30, zHi: -20, m: 4.18138e-2, name: "He⁺" },
                        O: { theta: 45, smooth: 25, vMax: 750, zLo: -27, zHi: -21, m: 0.167255, name: "O⁺" } };
  const speedHPCA = (E, m) => { const c = 2.99792458e8, r = E / (m * c * c / 1e6) + 1, b2 = 1 - 1 / (r * r); return c * (b2 > 0 ? Math.sqrt(b2) : 0) / 1000; };
  /** Bowyer–Watson with the sweep refinement (a triangle whose circumcircle lies wholly left of the sweep is final). */
  function delaunay(x, y) {
    const n = x.length;
    if (n < 3) return [];
    let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
    for (let i = 0; i < n; i++) { mnx = Math.min(mnx, x[i]); mxx = Math.max(mxx, x[i]); mny = Math.min(mny, y[i]); mxy = Math.max(mxy, y[i]); }
    const px = Array.from(x), py = Array.from(y), mx = (mnx + mxx) / 2, my = (mny + mxy) / 2, span = Math.max(mxx - mnx, mxy - mny, 1e-9);
    px.push(mx - 20 * span, mx, mx + 20 * span); py.push(my - span, my + 20 * span, my - span);
    const circ = (a, b, c) => {
      const ax = px[a], ay = py[a], bx = px[b], by = py[b], cx = px[c], cy = py[c], d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
      if (Math.abs(d) < 1e-18) return null;
      const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
      const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
      return [ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2];
    };
    const T = [], c0 = circ(n, n + 1, n + 2);
    if (!c0) return [];
    T.push({ a: n, b: n + 1, c: n + 2, cx: c0[0], cy: c0[1], r2: c0[2], alive: true });
    let active = [0];
    const order = Array.from({ length: n }, (_, i) => i).sort((p, q) => px[p] - px[q]);
    const edges = new Map();
    for (const i of order) {
      const X = px[i], Y = py[i], next = [];
      edges.clear();
      for (const ti of active) {
        const t = T[ti], dx = X - t.cx, dy = Y - t.cy, d2 = dx * dx + dy * dy;
        if (d2 <= t.r2 * (1 + 1e-12)) {
          t.alive = false;
          for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) { const k = Math.min(u, v) * 1048576 + Math.max(u, v); edges.set(k, (edges.get(k) || 0) + 1); }
        } else if (dx > 0 && dx * dx > t.r2) continue;
        else next.push(ti);
      }
      for (const [k, cnt] of edges) {
        if (cnt !== 1) continue;
        const u = Math.floor(k / 1048576), v = k % 1048576, c = circ(u, v, i);
        if (!c) continue;
        T.push({ a: u, b: v, c: i, cx: c[0], cy: c[1], r2: c[2], alive: true });
        next.push(T.length - 1);
      }
      active = next;
    }
    return T.filter(t => t.alive && t.a < n && t.b < n && t.c < n);
  }
  /** LinearNDInterpolator onto n² cell centers over ±vMax; NaN outside the hull. Near-duplicates averaged first. */
  function interpGrid(x, y, v, n, vMax) {
    const grid = new Float64Array(n * n).fill(NaN), q = 2 * vMax / n / 64, acc = new Map();
    for (let i = 0; i < x.length; i++) {
      const k = Math.round(x[i] / q) * 4194304 + Math.round(y[i] / q), e = acc.get(k);
      if (e) { e[0] += x[i]; e[1] += y[i]; e[2] += v[i]; e[3]++; } else acc.set(k, [x[i], y[i], v[i], 1]);
    }
    const pts = [...acc.values()].map(e => [e[0] / e[3], e[1] / e[3], e[2] / e[3]]);
    if (pts.length < 3) return grid;
    const ux = pts.map(p => p[0]), uy = pts.map(p => p[1]), uv = pts.map(p => p[2]), cell = 2 * vMax / n, idx = (c) => (c + vMax) / cell - 0.5;
    for (const t of delaunay(ux, uy)) {
      const x0 = ux[t.a], y0 = uy[t.a], x1 = ux[t.b], y1 = uy[t.b], x2 = ux[t.c], y2 = uy[t.c], den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (Math.abs(den) < 1e-18) continue;
      const a0 = Math.max(0, Math.floor(idx(Math.min(x0, x1, x2)))), a1 = Math.min(n - 1, Math.ceil(idx(Math.max(x0, x1, x2))));
      const b0 = Math.max(0, Math.floor(idx(Math.min(y0, y1, y2)))), b1 = Math.min(n - 1, Math.ceil(idx(Math.max(y0, y1, y2))));
      for (let ib = b0; ib <= b1; ib++) {
        const Y = -vMax + (ib + 0.5) * cell;
        for (let ia = a0; ia <= a1; ia++) {
          const X = -vMax + (ia + 0.5) * cell, l0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / den, l1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / den, l2 = 1 - l0 - l1;
          if (l0 >= -1e-9 && l1 >= -1e-9 && l2 >= -1e-9) grid[ib * n + ia] = l0 * uv[t.a] + l1 * uv[t.b] + l2 * uv[t.c];
        }
      }
    }
    return grid;
  }
  /** slice2d_smooth(width): a Gaussian kernel, c = ln(w) − 0.25 cells, zero padding past the grid, NaN propagating. */
  function slice2dSmooth(src, n, width) {
    let w = Math.max(2, width); if (w % 2 === 0) w--;
    if (w < 3) return src;
    const half = w >> 1, c = Math.log(w) - 0.25, ker = [];
    for (let i = -half; i <= half; i++) ker.push(Math.exp(-0.5 * (i / c) ** 2));
    const ks = ker.reduce((p, q) => p + q, 0);
    const pass = (inp, horiz) => {
      const out = new Float64Array(n * n).fill(NaN);
      for (let ib = 0; ib < n; ib++) for (let ia = 0; ia < n; ia++) {
        let s = 0, bad = false;
        for (let o = -half; o <= half; o++) {
          const ja = horiz ? ia + o : ia, jb = horiz ? ib : ib + o;
          if (ja < 0 || ja >= n || jb < 0 || jb >= n) continue;
          const v = inp[jb * n + ja];
          if (!isFinite(v)) { bad = true; break; }
          s += ker[o + half] / ks * v;
        }
        if (!bad) out[ib * n + ia] = s;
      }
      return out;
    };
    return pass(pass(src, true), false);
  }
  /** Three plane cuts of one HPCA half-spin. o: { frame, lmn, gsm, subtract } as the FPI cuts take them. The look
   *  directions are in the despun spin-plane frame (x toward the Sun, z the spin axis: within a few degrees of GSE). */
  function cutHPCA(A, o) {
    const R = HPCA_RECIPE[A.sp], slab = Math.sin(R.theta * DEG), bulk = o.subtract ? A.bulk : [0, 0, 0];
    const Ax = A.axes, toGSE = Ax && [[Ax[0][0], Ax[1][0], Ax[2][0]], [Ax[0][1], Ax[1][1], Ax[2][1]], [Ax[0][2], Ax[1][2], Ax[2][2]]];
    let rot = null, labels = LABELS.dbcs, tag = "DBCS (despun)";
    const wantsGSE = o.frame === "gse" || o.frame === "gsm" || (o.frame === "instrument" && o.lmn);
    if (wantsGSE && !toGSE) tag = "DBCS (no MEC attitude)";
    else if (o.frame === "instrument" && o.lmn) { rot = mul3(o.lmn, toGSE); labels = LABELS.lmn; tag = "LMN"; }
    else if (o.frame === "gse" || (o.frame === "gsm" && !o.gsm)) { rot = toGSE; tag = "GSE"; }
    else if (o.frame === "gsm") { rot = mul3(o.gsm, toGSE); tag = "GSM"; }
    else if (o.frame === "fac") {
      const bd = A.b && Ax ? apply3(Ax, A.b) : null;        // B (GSE) in the despun frame
      if (bd && A.bulk.some(x => x)) {
        const b = unit3(bd), c = cross3(b, unit3(A.bulk)), m = Math.hypot(...c);
        if (m > 1e-9) { const cc = c.map(x => x / m); rot = [b, cross3(cc, b), cc]; labels = LABELS.fac; tag = "B-aligned"; }
      } else tag = !bd ? "DBCS (no B for B-aligned)" : "DBCS (no V for B-aligned)";
    }
    const P = [[], [], []];                                 // per plane: a, b, f
    for (let a = 0; a < 16; a++) for (let k = 0; k < 16; k++) {
      const lat = (90 - A.colat[k]) * DEG, cl = Math.cos(lat), sl = Math.sin(lat);
      for (let e = 0; e < 63; e++) {
        const i = (a * 16 + k) * 63 + e, f = A.psd[i], ph = A.phi[i] * DEG;
        if (!(isFinite(f) && f >= 0)) continue;
        const v = speedHPCA(A.energy[e], R.m);
        let w = [v * cl * Math.cos(ph) - bulk[0], v * cl * Math.sin(ph) - bulk[1], v * sl - bulk[2]];
        if (rot) w = apply3(rot, w);
        const mag = Math.hypot(...w);
        if (!(mag > 0)) continue;
        [[0, 1, 2], [0, 2, 1], [1, 2, 0]].forEach(([ax, ay, off], pl) => { if (Math.abs(w[off]) / mag <= slab) { P[pl].push(w[ax], w[ay], f); } });
      }
    }
    const slices = P.map((pts, pl) => {
      const xs = [], ys = [], fs = [];
      for (let j = 0; j < pts.length; j += 3) { xs.push(pts[j]); ys.push(pts[j + 1]); fs.push(pts[j + 2]); }
      const g = grid2D(xs, ys, fs, R.smooth, R.vMax), [ax, ay] = [[0, 1], [0, 2], [1, 2]][pl];
      return { f: g.f, n: g.n, vMax: R.vMax, labels: [labels[ax], labels[ay]], mark: null, points: xs.length };
    });
    const note = [tag, o.subtract ? `axes −V(HPCA ${R.name})` : "s/c frame", `±${R.theta}° slab · 2-D interpolation · smooth ${R.smooth}`, "survey half-spin · azimuths from MEC"].join(" · ");
    return { slices, tag, note, start: A.t0, end: A.t0 + 10, zLo: R.zLo, zHi: R.zHi };
  }

  const SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
  const sup = (n) => String(n).split("").map(ch => SUP[ch]).join("");
  const jet = (t) => { const x = clamp(t, 0, 1), c = (m) => clamp(1.5 - Math.abs(4 * (x - m)), 0, 1); return [c(0.75), c(0.5), c(0.25)]; };
  /** ContourLines.segments: marching squares on the grid at one level, in grid units (x along a, y along b). */
  function contourSegments(g, n, level, out) {
    const cr = (p, q) => { const d = q - p; return Math.abs(d) < 1e-300 ? 0.5 : (level - p) / d; };
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const v0 = g[j * n + i], v1 = g[j * n + i + 1], v2 = g[(j + 1) * n + i + 1], v3 = g[(j + 1) * n + i];
      if (!(isFinite(v0) && isFinite(v1) && isFinite(v2) && isFinite(v3))) continue;
      const code = (v0 >= level ? 1 : 0) | (v1 >= level ? 2 : 0) | (v2 >= level ? 4 : 0) | (v3 >= level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const pb = [i + cr(v0, v1), j], pr = [i + 1, j + cr(v1, v2)], pt = [i + cr(v3, v2), j + 1], pl = [i, j + cr(v0, v3)];
      const add = (p, q) => out.push(p[0], p[1], q[0], q[1]);
      switch (code) {
        case 1: case 14: add(pl, pb); break;
        case 2: case 13: add(pb, pr); break;
        case 3: case 12: add(pl, pr); break;
        case 4: case 11: add(pr, pt); break;
        case 6: case 9: add(pb, pt); break;
        case 7: case 8: add(pl, pt); break;
        case 5: { const c = (v0 + v1 + v2 + v3) / 4; if (c >= level) { add(pl, pt); add(pb, pr); } else { add(pl, pb); add(pr, pt); } break; }
        case 10: { const c = (v0 + v1 + v2 + v3) / 4; if (c >= level) { add(pl, pb); add(pr, pt); } else { add(pl, pt); add(pb, pr); } break; }
      }
    }
  }
  const sliceCv = document.createElement("canvas");
  /** VDFSliceRender: one publication-style panel in a w × h cell — white, the jet raster with decade contours, a boxed
   *  axis in 10³ km/s with a dashed zero cross, the bulk dotted on a spacecraft-frame cut, and the decade color bar. */
  function drawSlice(ctx, x0, y0, w, h, s, cLo, cHi, levels) {
    const mL = 48, mR = 52, mT = 8, mB = 36, side = Math.min(w - mL - mR, h - mT - mB);
    if (side <= 30) return;
    const ox = x0 + mL, oy = y0 + mT, n = s.n, vMax = s.vMax, scale = side / (2 * vMax), step = 2 * vMax / n, first = -vMax + step / 2;
    const img = new ImageData(n, n), logf = new Float64Array(n * n).fill(NaN);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const f = s.f[j * n + i];
      if (!(isFinite(f) && f > 0)) continue;
      const lf = Math.log10(f), [r, g, b] = jet((lf - cLo) / (cHi - cLo)), o = ((n - 1 - j) * n + i) * 4;
      logf[j * n + i] = lf;
      img.data[o] = r * 255 + 0.5; img.data[o + 1] = g * 255 + 0.5; img.data[o + 2] = b * 255 + 0.5; img.data[o + 3] = 255;
    }
    sliceCv.width = sliceCv.height = n;
    sliceCv.getContext("2d").putImageData(img, 0, 0);
    ctx.save(); ctx.beginPath(); ctx.rect(ox, oy, side, side); ctx.clip();
    ctx.imageSmoothingEnabled = false; ctx.drawImage(sliceCv, ox, oy, side, side); ctx.imageSmoothingEnabled = true;
    if (levels > 0) {                                       // pyspedas's olines: levels across the color range, on log10 f
      const seg = [];
      for (let k = 0; k < levels; k++) contourSegments(logf, n, cLo + k / levels * (cHi - cLo), seg);
      const X = (gi) => ox + (first + gi * step + vMax) * scale, Y = (gj) => oy + side - (first + gj * step + vMax) * scale;
      ctx.beginPath();
      for (let k = 0; k < seg.length; k += 4) { ctx.moveTo(X(seg[k]), Y(seg[k + 1])); ctx.lineTo(X(seg[k + 2]), Y(seg[k + 3])); }
      ctx.strokeStyle = "#000"; ctx.lineWidth = 0.4; ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "#000"; ctx.lineWidth = 0.8; ctx.strokeRect(ox, oy, side, side);
    const cx = ox + side / 2, cy = oy + side / 2;
    ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(ox + side, cy); ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + side); ctx.stroke(); ctx.restore();
    if (s.mark) {                                           // the bulk velocity on a spacecraft-frame cut (Torbert et al. 2018)
      ctx.save(); ctx.setLineDash([1.2, 2.4]); ctx.strokeStyle = "rgba(0,0,0,0.85)"; ctx.lineWidth = 0.9; ctx.beginPath();
      if (Math.abs(s.mark[0]) < vMax && Math.abs(s.mark[0]) > step / 2) { const x = ox + (s.mark[0] + vMax) / (2 * vMax) * side; ctx.moveTo(x, oy); ctx.lineTo(x, oy + side); }
      if (Math.abs(s.mark[1]) < vMax && Math.abs(s.mark[1]) > step / 2) { const y = oy + side - (s.mark[1] + vMax) / (2 * vMax) * side; ctx.moveTo(ox, y); ctx.lineTo(ox + side, y); }
      ctx.stroke(); ctx.restore();
    }
    const vk = vMax / 1000, stepV = [0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 50].find(v => vk / v <= 3.2) || 100;
    const ticks = [0];
    for (let t = stepV; t < vk; t += stepV) ticks.push(t, -t);
    ctx.fillStyle = "#000"; ctx.strokeStyle = "#000"; ctx.lineWidth = 0.6;
    for (const v of ticks) {
      const px = ox + (v * 1000 + vMax) / (2 * vMax) * side, py = oy + side - (v * 1000 + vMax) / (2 * vMax) * side;
      ctx.beginPath(); ctx.moveTo(px, oy + side); ctx.lineTo(px, oy + side - 3); ctx.moveTo(ox, py); ctx.lineTo(ox + 3, py); ctx.stroke();
      const lbl = stepV < 1 ? v.toFixed(1) : v.toFixed(0);
      rich(ctx, lbl, px, oy + side + 8, { size: 8.5, align: "center", color: "#000", mono: true });
      rich(ctx, lbl, ox - 4, py, { size: 8.5, align: "right", color: "#000", mono: true });
    }
    rich(ctx, `${s.labels[0]} (10³ km/s)`, ox + side / 2, oy + side + 24, { size: 9.5, weight: 600, align: "center", color: "#000" });
    ctx.save(); ctx.translate(ox - 36, cy); ctx.rotate(-Math.PI / 2);
    rich(ctx, `${s.labels[1]} (10³ km/s)`, 0, 0, { size: 9.5, weight: 600, align: "center", color: "#000" }); ctx.restore();
    const cbX = ox + side + 8, cbW = 9;
    for (let i = 0; i < 40; i++) {
      const [r, g, b] = jet(i / 40);
      ctx.fillStyle = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
      ctx.fillRect(cbX, oy + side - (i / 40 + 1 / 40) * side, cbW, side / 40 + 0.6);
    }
    ctx.strokeStyle = "#000"; ctx.lineWidth = 0.5; ctx.strokeRect(cbX, oy, cbW, side);
    const dLo = Math.ceil(cLo), dHi = Math.floor(cHi), sd = Math.max(1, Math.floor((dHi - dLo) / 3));
    for (let d = dLo; d <= dHi; d += sd) rich(ctx, `10${sup(d)}`, cbX + cbW + 3, oy + side - (d - cLo) / (cHi - cLo) * side, { size: 6.5, color: "#000" });
    rich(ctx, "s³/cm⁶", cbX + cbW / 2 + 4, oy + side + 8, { size: 6.5, align: "center", color: "rgba(0,0,0,0.7)" });
  }

  // ───────────────────────── the overview strip ─────────────────────────
  function Strip(D, app) {
    const cv = $("#strip"), [S0, S1] = D.m.event.span;
    let base = null, G = null;
    function layout(w, h) {
      const narrow = w < 560, left = narrow ? 62 : 100, right = narrow ? 44 : 64, top = 18, bottom = 20, H = h - top - bottom;
      return { w, h, narrow, P: { x: left, y: top, w: w - left - right, h: H }, B: { x: left, y: top, w: w - left - right, h: H / 2 }, I: { x: left, y: top + H / 2, w: w - left - right, h: H / 2 } };
    }
    function drawBase() {
      const { ctx, w, h, dpr } = sizeCanvas(cv);
      G = layout(w, h);
      // the plot is drawn once per size into an offscreen canvas; the window and cursor go on top
      base = document.createElement("canvas"); base.width = cv.width; base.height = cv.height;
      const c = base.getContext("2d");
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
      const { B, I, P } = G;
      c.fillStyle = "#eceaf2"; c.fillRect(B.x, B.y, B.w, B.h);
      const rows = [["b", 3, COL.mag], ["b", 0, COL.x], ["b", 1, COL.y], ["b", 2, COL.z]];
      const rr = runs(D, "fgm", S0, S1, false);
      let lo = Infinity, hi = -Infinity;
      for (const [name, c] of rows) [lo, hi] = extent(rr, col(name, c), lo, hi);
      const pad = (hi - lo) * 0.08, yOf = (v) => B.y + B.h - (v - lo + pad) / (hi - lo + 2 * pad) * B.h;
      for (const [name, k, color] of rows) stroke(c, B, S0, S1, rr, col(name, k), yOf, color, 1);
      for (const v of nice(lo, hi, 2)) {
        const y = yOf(v);
        if (y < B.y + 5 || y > B.y + B.h - 4) continue;
        c.fillStyle = INK; c.fillRect(B.x - 4, Math.round(y), 4, 1);
        rich(c, String(v), B.x - 6, y, { size: 9.5, align: "right", color: INK2 });
      }
      const win = specRange(D, "dis", "dis", S0, S1, false);
      spectrogram(c, I, S0, S1, D, "dis", false, dpr, LIVE ? win : null);
      energyAxis(c, I, D.erange.dis);
      colorbar(c, I.x + I.w + 6, I.y + 2, 8, I.h - 4, win);
      [["|B|", COL.mag], ["X", COL.x], ["Y", COL.y], ["Z", COL.z]].forEach(([s, color], i) =>
        rich(c, s, B.x + B.w + 6, B.y + 6 + i * (B.h - 10) / 3, { size: 9, weight: 600, color }));
      for (const R of [B, I]) { c.strokeStyle = "rgba(29,29,34,0.45)"; c.lineWidth = 1; c.strokeRect(Math.round(R.x) + 0.5, Math.round(R.y) + 0.5, Math.round(R.w) - 1, Math.round(R.h)); }
      if (G.narrow) {
        rich(c, "B", 6, B.y + B.h / 2, { size: 10, weight: 600 }); rich(c, "Ions", 6, I.y + I.h / 2, { size: 10, weight: 600 });
      } else {
        rich(c, "B", B.x - 66, B.y + B.h / 2 - 6, { size: 11, weight: 600, align: "center" }); rich(c, "(nT)", B.x - 66, B.y + B.h / 2 + 7, { size: 9.5, align: "center", color: INK2 });
        rich(c, "Ions", I.x - 66, I.y + I.h / 2 - 6, { size: 11, weight: 600, align: "center" }); rich(c, "(eV)", I.x - 66, I.y + I.h / 2 + 7, { size: 9.5, align: "center", color: INK2 });
      }
      const { ticks } = timeTicks(S0, S1, P.w * 0.9);
      for (const t of ticks) {
        const x = P.x + (t - S0) / (S1 - S0) * P.w;
        c.fillStyle = INK; c.fillRect(Math.round(x), P.y + P.h, 1, 3);
        rich(c, clock(t).slice(0, 5), x, P.y + P.h + 10, { size: 9.5, align: "center" });
      }
    }
    function draw() {
      if (!base || cv.width !== Math.round(cv.clientWidth * Math.min(window.devicePixelRatio || 1, 2))) drawBase();
      const { ctx, w, h } = sizeCanvas(cv), { P } = G;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(base, 0, 0);
      ctx.setTransform(cv.width / w, 0, 0, cv.height / h, 0, 0);
      const xOf = (t) => P.x + (t - S0) / (S1 - S0) * P.w, x0 = xOf(app.a), x1 = Math.max(xOf(app.b), x0 + 2);
      ctx.fillStyle = "rgba(243,154,30,0.2)"; ctx.fillRect(x0, P.y, x1 - x0, P.h);
      ctx.strokeStyle = ORANGE; ctx.lineWidth = 1.5; ctx.strokeRect(x0, P.y + 0.75, x1 - x0, P.h - 1.5);
      const tag = span(app.b - app.a);
      ctx.font = `600 10px ${SYS}`;
      const tw = ctx.measureText(tag).width + 12, tx = clamp((x0 + x1) / 2 - tw / 2, P.x, P.x + P.w - tw);
      ctx.fillStyle = ORANGE; ctx.fillRect(tx, 2, tw, 14);
      rich(ctx, tag, tx + tw / 2, 9, { size: 10, weight: 600, align: "center", color: "#fff" });
      if (app.hover !== null) {
        const x = Math.round(xOf(app.hover)) + 0.5;
        ctx.strokeStyle = "rgba(20,20,26,0.6)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, P.y); ctx.lineTo(x, P.y + P.h); ctx.stroke();
      }
    }
    // drag the window, or its edges; press elsewhere to move it there
    let mode = null, grab = 0, start = null;
    const tAt = (e) => { const r = cv.getBoundingClientRect(); return S0 + (e.clientX - r.left - G.P.x) / G.P.w * (S1 - S0); };
    const pxPerS = () => G.P.w / (S1 - S0);
    cv.addEventListener("pointerdown", (e) => {
      if (!G || e.button !== 0) return;
      const t = tAt(e), edge = Math.min((e.pointerType === "touch" ? 16 : 6) / pxPerS(), e.pointerType === "touch" ? Math.max((app.b - app.a) / 4, 6 / pxPerS()) : Infinity);
      if (Math.abs(t - app.a) < edge) mode = "a";
      else if (Math.abs(t - app.b) < edge) mode = "b";
      else if (t > app.a && t < app.b) { mode = "move"; grab = t - app.a; }
      else { const half = (app.b - app.a) / 2; app.setFocus(t - half, t + half); mode = "move"; grab = half; }
      start = [app.a, app.b];
      cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener("pointermove", (e) => {
      if (!G) return;
      const t = clamp(tAt(e), S0, S1), edge = 6 / pxPerS();
      cv.style.cursor = mode === "a" || mode === "b" || Math.abs(t - app.a) < edge || Math.abs(t - app.b) < edge ? "ew-resize" : t > app.a && t < app.b ? "grab" : "crosshair";
      if (mode === "move") { const s = app.b - app.a; app.setFocus(t - grab, t - grab + s); }
      else if (mode === "a") app.setFocus(Math.min(t, app.b - 2), app.b);
      else if (mode === "b") app.setFocus(app.a, Math.max(t, app.a + 2));
      else app.setHover(t, null);
    });
    const end = () => { mode = null; };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", () => { if (start) app.setFocus(...start); mode = null; });
    cv.addEventListener("pointerleave", (e) => { if (!mode && e.pointerType !== "touch") app.setHover(null, null); });
    cv.addEventListener("dblclick", () => app.setFocus(...app.home));
    return { draw, rebuild: () => { base = null; draw(); } };
  }

  // ───────────────────────── the data window ─────────────────────────
  const PROBE_COL = { 1: "#ebebeb", 2: "#ed7821", 3: "#128c66", 4: "#4fa8ed" };
  const MMS_FAM = [1, 2, 3, 4], THM_FAM = LIVE ? ["tha", "thd", "the", "thb", "thc"] : ["tha", "THEMIS-D", "THEMIS-E"];
  const CL_FAM = LIVE ? ["c1", "c2", "c3", "c4"] : ["Cluster-1", "Cluster-2", "Cluster-3", "c4"];
  const L1_FAM = ["ace", "wind", "dscovr", "solar1", "imap"];
  const CRAFT = {
    1: { name: "MMS1", col: PROBE_COL[1], mission: "mms", family: MMS_FAM }, 2: { name: "MMS2", col: PROBE_COL[2], mission: "mms", family: MMS_FAM },
    3: { name: "MMS3", col: PROBE_COL[3], mission: "mms", family: MMS_FAM }, 4: { name: "MMS4", col: PROBE_COL[4], mission: "mms", family: MMS_FAM },
    tha: { name: "THEMIS-A", col: "#ff74c4", mission: "tha", family: THM_FAM },
    c4: { name: "Cluster-4", col: "#7fe3a1", mission: "c4", family: CL_FAM },
  };
  if (LIVE) Object.assign(CRAFT, {
    thd: { name: "THEMIS-D", col: "#ff9a52", mission: "tha", family: THM_FAM }, the: { name: "THEMIS-E", col: "#c18cff", mission: "tha", family: THM_FAM },
    thb: { name: "ARTEMIS-P1", col: "#f2d36b", mission: "tha", family: THM_FAM }, thc: { name: "ARTEMIS-P2", col: "#e8b04a", mission: "tha", family: THM_FAM },
    c1: { name: "Cluster-1", col: "#a8f0c0", mission: "c4", family: CL_FAM }, c2: { name: "Cluster-2", col: "#62d9a0", mission: "c4", family: CL_FAM },
    c3: { name: "Cluster-3", col: "#3fbf86", mission: "c4", family: CL_FAM },
    omni: { name: "OMNI", col: "#f7c55c", mission: "omni", family: ["omni", "idx"] },
    idx: { name: "Geomagnetic indices", col: "#8fb4ff", mission: "idx", family: ["omni", "idx"] },
    ace: { name: "ACE", col: "#e07b00", mission: "l1", family: L1_FAM },
    wind: { name: "Wind", col: "#008c8c", mission: "l1", family: L1_FAM },
    dscovr: { name: "DSCOVR", col: "#7f33b3", mission: "l1", family: L1_FAM },
    solar1: { name: "SOLAR-1", col: "#c0399f", mission: "l1", family: L1_FAM },      // Helios's SOLAR-1 color
    imap: { name: "IMAP", col: "#2f74c0", mission: "l1", family: L1_FAM },
    g16: { name: "GOES-16", col: "#34d27b", mission: "goes", family: ["g16", "g17", "g18", "g19"] }, g17: { name: "GOES-17", col: "#2bb86a", mission: "goes", family: ["g16", "g17", "g18", "g19"] },
    g18: { name: "GOES-18", col: "#5fe39a", mission: "goes", family: ["g16", "g17", "g18", "g19"] }, g19: { name: "GOES-19", col: "#1f9d57", mission: "goes", family: ["g16", "g17", "g18", "g19"] },
    sdo: { name: "SDO", col: "#ffe27a", mission: "sdo", family: ["sdo"] },        // its window is the Sun's images (SunWindow)
    maven: { name: "MAVEN", col: "#ff9c7a", mission: "maven", family: ["maven"] },  // Helios's helioColor
    sta: { name: "STEREO-A", col: "#e5533a", mission: "sta", family: ["sta"] },     // red, as its coronagraph
    // the view's own fleet colors (hsoview.js CAT); Parker Solar Probe's is Helios's PSP marker
    rbspa: { name: "RBSP-A", col: "#ff7fa8", mission: "rbsp", family: ["rbspa", "rbspb"] }, rbspb: { name: "RBSP-B", col: "#e0608c", mission: "rbsp", family: ["rbspa", "rbspb"] },
    arase: { name: "Arase", col: "#ff9e3d", mission: "arase", family: ["arase"] },
    geotail: { name: "Geotail", col: "#9fb3c8", mission: "geotail", family: ["geotail"] },
    ts1: { name: "TRACERS-1", col: "#4fd8e8", mission: "tracers", family: ["ts1", "ts2"] }, ts2: { name: "TRACERS-2", col: "#2bb0c2", mission: "tracers", family: ["ts1", "ts2"] },
    psp: { name: "Parker Solar Probe", col: "#ffb066", mission: "psp", family: ["psp"] },
    solo: { name: "Solar Orbiter", col: "#b07cff", mission: "solo", family: ["solo"] },   // Helios's Solar Orbiter color (PlanetaryMagnetosphere)
    messenger: { name: "MESSENGER", col: "#ffc857", mission: "messenger", family: ["messenger"] },   // the Mercury view's MESSENGER
    // the Mars view's imagery craft (MarsWindow), in Helios's MarsScene colors
    mro: { name: "MRO", col: "#b7e07a", mission: "mro", family: ["mro"] },
    tianwen1: { name: "Tianwen-1", col: "#ff6f91", mission: "tianwen1", family: ["tianwen1"], noWindow: true },   // its position and orbit; its MOMAG data window is the Mac app's
    perseverance: { name: "Perseverance", col: "#5ce1e6", mission: "perseverance", family: ["perseverance"] },
    curiosity: { name: "Curiosity", col: "#ffc061", mission: "curiosity", family: ["curiosity"] },
  });
  /** The craft a click on the view opens: the demo carries one probe of each other mission, and stands it in for the rest. */
  const representative = (name) => {
    if (LIVE) {
      const art = { "ARTEMIS-P1": "thb", "ARTEMIS-P2": "thc", ACE: "ace", Wind: "wind", DSCOVR: "dscovr", "SOLAR-1": "solar1", IMAP: "imap", SDO: "sdo", Sun: "sdo", MAVEN: "maven", "STEREO-A": "sta",
                    "RBSP-A": "rbspa", "RBSP-B": "rbspb", Arase: "arase", Geotail: "geotail", "TRACERS-1": "ts1", "TRACERS-2": "ts2", "Parker SP": "psp", "Parker Solar Probe": "psp", "Solar Orbiter": "solo", MESSENGER: "messenger",
                    MRO: "mro", Perseverance: "perseverance", Curiosity: "curiosity" }[name];
      if (art) return art;
      const g = /^GOES-(1[6-9])$/.exec(name);
      if (g) return `g${g[1]}`;
      const m = /^THEMIS-([ADE])$/.exec(name) || /^Cluster-([1-4])$/.exec(name);
      return m ? (/\d/.test(m[1]) ? `c${m[1]}` : `th${m[1].toLowerCase()}`) : null;
    }
    return /^THEMIS/.test(name) ? "tha" : /^Cluster/.test(name) ? "c4" : null;
  };
  const WINDOW_CHOICES = [5, 10, 30, 90, 180];             // ±minutes, as HSOScreen.windowChoices
  const NO_ANALYSIS = new Set(["l1", "omni", "idx", "maven", "sta", "rbsp", "arase", "geotail", "tracers", "psp", "solo", "messenger"]);
  const IDX_CHOICES = [720, 1440, 2880, 4320];             // the indices window: ±12 h … ±3 d (GeoIndicesPanelView.halfWidths)
  const NOW_PAGE = LIVE && !!SRC.now;                      // ?t=now: a window ends at the present, so its range is "last …"
  const rangeLabel = (m) => (NOW_PAGE && m < 720 ? `last ${2 * m >= 60 && (2 * m) % 60 === 0 ? `${2 * m / 60}h` : `${2 * m}m`}`
    : m >= 1440 && m % 1440 === 0 ? `±${m / 1440}d` : m >= 60 && m % 60 === 0 ? `±${m / 60}h` : `±${m}m`);
  // VDFPresets: a preset sets every electron option it covers. "App default" is Helios's own; the crescent preset is this
  // demo's recipe for the perpendicular crescent of Burch et al. (2016), which Helios's list does not carry.
  const VDF_PRESETS = [
    { id: "default", name: "App default", v: { frame: "instrument", vmax: 25000, contours: 8, sigma: 0, records: 1, subtract: true, zlo: -31, zhi: -25 } },
    { id: "burch", name: "Burch et al. 2016 crescent (electrons)", v: { frame: "fac", vmax: 15000, contours: 8, sigma: 0, records: 1, subtract: true, zlo: -30, zhi: -25 } },
  ];
  const VDF_OPTS = [["frame", "frame"], ["vmax", "electron axes"], ["contours", "electron contours"], ["sigma", "electron smoothing"],
                    ["records", "electron slice time"], ["subtract", "electron subtract"], ["zlo", "electron colors"], ["zhi", "electron colors"]];
  const CRESCENT_T = { 2: (Date.UTC(2015, 9, 16, 13, 7, 2, 195) - T0) / 1000, 3: (Date.UTC(2015, 9, 16, 13, 7, 2, 212) - T0) / 1000 };
  const HAS_CRESCENT = !LIVE || Math.abs(CRESCENT_T[2] - (SRC.at - SRC.t0) / 1000) < SRC.burstHalf;         // 13:07:02.195 on MMS2; MMS3's crescent record starts at 02.212
  const CRESCENT_HELP = "Burch et al. (2016)'s perpendicular crescent: a cut at 13:07:02.195 on MMS2 (02.212 on MMS3), B-aligned, axes ±15×10³ km/s, colors 10⁻³⁰–10⁻²⁵ s³/cm⁶, and the figure ±5 s around it";
  const CUT_COLORS = ["#1F6FD8", "#E8760C", "#2AA24A", "#8E44AD", "#D8322B", "#0E9AA7", "#C2185B", "#8D6E63"];   // VDFCutPalette
  const CHEV = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" stroke-width="1.4" fill="none"/></svg>';
  // SF Symbols' arrow.left.and.right.circle.fill, gold, as Helios draws its reset
  const RESET = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4 8h8M6 5.6L3.8 8 6 10.4M10 5.6L12.2 8 10 10.4" fill="none" stroke="#14161b" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const HAM = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11"/></svg>';
  const SAVE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2v7.6M4.9 6.9 8 10l3.1-3.1M3 11.2v1.6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.6" stroke-linejoin="round"/></svg>';
  const CSV = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.4" y="3" width="11.2" height="10" rx="1.4"/><path d="M2.4 6.4h11.2M2.4 9.7h11.2M6.2 6.4V13M9.9 6.4V13"/></svg>';   // Helios's "tablecells"
  const SAVED = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="#5fd08a" stroke="none"/><path d="M4.8 8.3 7 10.5l4.3-4.8" stroke="#0c1410" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  const CANON = ["b", "ionSpec", "elecSpec", "n", "ti", "te", "tanis", "p", "vi", "ve", "jfpi", "jpar", "jperp", "e"];
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const DAY = (() => { const d = new Date(T0 + 7200e3); return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`; })();
  const hmsShort = (t) => { const s = clock(t, true); return s.endsWith(".000") ? s.slice(0, 8) : s; };
  const durText = (s) => (s < 10 ? `${s.toFixed(2)} s` : s < 100 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`);
  /** "13:07:02.175", "13:07:02" or "13:07" on the event's day → seconds from 11:00 UT; null when it does not parse. */
  function parseClock(str) {
    const p = String(str).trim().split(":");
    if (p.length < 2 || p.length > 3) return null;
    const h = +p[0], m = +p[1], s = p.length === 3 ? +p[2] : 0;
    if (![h, m, s].every(isFinite) || h < 0 || h > 23 || m < 0 || m > 59 || s < 0 || s >= 61) return null;
    const d = new Date(T0);                                 // seconds from T0, on T0's day
    return h * 3600 + m * 60 + s - (d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds());
  }
  /** The tools sidebar's controls (ToolsKit): headings, disclosures, checkboxes, switches, notes and option rows. */
  const tk = {
    h: (title, trailing) => `<div class="tk-h"><b>${title}</b>${trailing ? `<span>${trailing}</span>` : ""}</div>`,
    dis: (key, title, open, body, trailing) => `<div class="tk-dis${open ? " open" : ""}"><button class="tk-dh" data-act="toggle" data-key="${esc(key)}" aria-expanded="${open}"><i></i><span>${title}</span>${trailing ? `<em>${trailing}</em>` : ""}</button>${open ? `<div class="tk-db">${body}</div>` : ""}</div>`,
    ck: (attr, label, on, help, off) => `<label class="tk-ck${off ? " na" : ""}" title="${esc(help || label)}"><input type="checkbox" ${attr}${on ? " checked" : ""}${off ? " disabled" : ""}><span>${label}</span></label>`,
    sw: (attr, label, on, help, off) => `<label class="tk-sw${off ? " na" : ""}" title="${esc(help || label)}"><span>${label}</span><input type="checkbox" role="switch" ${attr}${on ? " checked" : ""}${off ? " disabled" : ""}></label>`,
    note: (text, caution) => `<p class="tk-note${caution ? " caution" : ""}">${text}</p>`,
    opt: (label, control, cls = "") => `<div class="tk-opt ${cls}"><span class="tk-l">${label}</span>${control}</div>`,
    sel: (attr, options, value) => `<select ${attr}>${options.map(([v, t, off]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}${off ? " disabled" : ""}>${t}</option>`).join("")}</select>`,
    seg: (attr, options, value) => `<div class="tk-seg">${options.map(([v, t, off]) => `<button ${attr}="${v}" aria-pressed="${v === value}"${off ? ` disabled title="${esc(off)}"` : ""}>${t}</button>`).join("")}</div>`,
    link: (act, title, help, off) => `<button class="tk-link" data-act="${act}" title="${esc(help || title)}"${off ? " disabled" : ""}>${title}</button>`,
  };

  /**
   * A data window, as Helios's SpacecraftDataPanel: the bar (the craft menu, the tools button, the VDF cuts with + Add, the
   * range), the tools sidebar with its Figure and Analysis tabs, the figure, and the side panels beside it — the LMN
   * frame workbench and the VDF cuts, one column each. The HSO screen floats these over its view; the workspace docks one.
   * host: { el, S, app (the workspace's clock; none for a window of its own), pinned, span(), moment(), widen(W, dw),
   *         setRange(W, minutes), onCraft(W) }.
   */
  function DataWindow(D, n0, host) {
    const el = host.el;
    el.classList.add("fw");
    el.innerHTML = `<div class="fw-bar">
        <span class="tl"><button class="tl-c" aria-label="Close"></button><button class="tl-m" aria-label="Minimize"></button><button class="tl-z" aria-label="Fill the screen"></button></span>
        <div class="fw-pick"><button class="pick fw-pb" aria-haspopup="listbox" aria-expanded="false"><i class="sw"></i><span></span>${CHEV}</button><div class="pick-menu" role="listbox" aria-label="Spacecraft" hidden></div></div>
        <button class="fw-ic fw-sb" aria-label="Show the figure and analysis tools" aria-pressed="false" title="Figure and analysis tools">${HAM}</button>
        ${host.pinned != null ? `<span class="fw-pin" title="Pinned: opened while the time machine was at this moment">${clock(host.pinned)} UTC</span>` : ""}
        <div class="fw-cuts" hidden><span class="fc-l">VDF cuts</span><span class="fc-chips"></span>${HAS_CRESCENT ? `<button class="fc-cres" title="${esc(CRESCENT_HELP)}">Crescent</button>` : ""}<div class="fw-add"><button class="pick fc-add" aria-haspopup="menu" aria-expanded="false" title="Add a VDF cut: a species at the current time. Then drag its numbered line, or type its time in its column."><b>+</b>Add</button><div class="pick-menu fc-menu" role="menu" hidden></div></div></div>
        <div class="fw-range"><button class="fw-ic fw-csv" aria-label="Save this window's data as CSV" title="Save the data as CSV files, as the window draws them. Each subplot is one file. They come in a zip with a README.">${CSV}</button><button class="fw-ic fw-save" aria-label="Save this figure as a PNG" title="Save this figure as a PNG, as it is drawn: its range, subplots, LMN frame, painted regions and VDF cuts">${SAVE}</button><button class="fw-reset" hidden aria-label="Reset the time range" title="Reset the trimmed time range to the full ±window (or double-click the figure)">${RESET}</button><button class="pick fw-rb" aria-haspopup="listbox" aria-expanded="false"><span></span>${CHEV}</button><div class="pick-menu" role="listbox" aria-label="Time range" hidden>${WINDOW_CHOICES.map(m => `<button role="option" data-m="${m}">${rangeLabel(m)}</button>`).join("")}</div></div>
      </div>
      <div class="fw-banner" role="note" hidden><p class="fw-bt" style="max-height:40vh;overflow:auto;overflow-wrap:anywhere"></p><button class="fw-ask fw-again" type="button" hidden>Ask again</button><button class="fw-again fw-full" type="button" hidden></button><button class="fw-bx" type="button" aria-label="Dismiss this note" title="Dismiss this note. It comes back if the window's data change.">×</button></div>
      <div class="fw-main">
        <aside class="fw-side tk" aria-label="Figure and analysis tools" hidden></aside>
        <div class="fw-body"><canvas class="fw-plot" aria-label="The window's data: magnetic field, spectrograms, moments and currents"></canvas><canvas class="fw-over" aria-hidden="true"></canvas><div class="panel-loading" role="status" hidden></div></div>
        <section class="fw-lmn tk" aria-label="LMN frame" hidden></section>
        <section class="fw-vdf" aria-label="Velocity distribution cuts" hidden><div class="vd-cols"></div><p class="vd-empty">Press + above to add a cut — a species at an instant. Each cut is a numbered, colored line on the figure and a column of its three plane cuts here.</p></div>
      </div>
      <span class="fw-grip" aria-hidden="true"></span>`;
    const W = {
      n: 0, el, host, view: Object.create(D), tab: "figure", sideOpen: false, open: new Set(), extra: 0,
      lmn: { panel: false, frame: null, on: true, draft: false, range: null, mark: true, error: null, copied: false },
      vdf: Object.assign({ on: false, cuts: [], data: null, id: 0, preset: "default" }, VDF_PRESETS[0].v),
      bands: [], paint: null,
    };
    const A = host.app || { hover: null, hoverY: null, sel: null };
    if (!host.app) {
      A.setFocus = (a, b) => {
        const [S0, S1] = W.view.span || D.m.event.span, s = clamp(b - a, 2, S1 - S0);   // a window with its own span (indices)
        A.a = clamp(a, S0, S1 - s); A.b = A.a + s;
        W.redraw(); W.rangeText();
      };
      A.setHover = (t) => { A.hover = t; W.panel && W.panel.overlay(); };
      [A.a, A.b] = host.span(); A.home = [A.a, A.b];
    }
    W.app = A;
    let queued = false, lastDraw = -Infinity;             // a redraw waiting for the next frame; when the last one ran
    // A fetching bar is drawn with the whole figure, so its progress redraws the figure: a few times a second, not once
    // a frame as the bytes come in (EDP's 14 MB redrew a five-row figure 58 times in 2.7 s, 2.6 s of drawing, 2026-12-17).
    // A redraw for any other reason is not held back.
    const BAR_MS = 250;
    let barTimer = null;
    const barRedraw = () => {
      if (barTimer || queued) return;
      const wait = lastDraw + BAR_MS - performance.now();
      if (wait <= 0) W.redraw(); else barTimer = setTimeout(() => { barTimer = null; W.redraw(); }, wait);
    };
    if (LIVE) window.addEventListener("hso-progress", (e) => { if (e.detail.n === W.n) barRedraw(); });
    if (LIVE) setInterval(() => {                            // the indeterminate bars move between the progress events
      const Cd = D.craft[W.n];
      if (!Cd || !Cd.lazyBusy || el.hidden) return;
      if (Object.keys(Cd.lazyBusy).some(g => Cd.lazyBusy[g] && !(Cd.lazyDone && Cd.lazyDone[g]))) barRedraw();
    }, 120);
    if (LIVE) window.addEventListener("hso-burst", (e) => {     // live: the burst data arrived after the window drew
      const d = D.craft[W.n];
      if (W.n !== e.detail || !d) return;                    // (its data are being fetched again)
      Object.assign(W.view, { bu: d.bu, segs: d.segs, erange: d.erange });
      W.redraw(); redrawCuts();
    });
    W.panel = Panel(W.view, A, $(".fw-plot", el), $(".fw-over", el), {
      mission: CRAFT[n0].mission, stack: MISSIONS[CRAFT[n0].mission].stack.slice(),
      onMark: (k, t) => (W.vdf.on && k < W.vdf.cuts.length ? moveCut(W.vdf.cuts[k], t) : FX && FX.drag(t)),
      onInterval: (a, b) => { W.lmn.range = [a, b]; W.redraw(); lmnTimes(); },
      onPaint: (kind, a, b) => { W.bands.push({ kind, a, b }); W.bands.sort((p, q) => p.a - q.a); renderSide(); renderLMN(); W.redraw(); },
    });
    const C = W.cfg = W.panel.cfg;
    const side = $(".fw-side", el), lmnEl = $(".fw-lmn", el), vdfEl = $(".fw-vdf", el), cols = $(".vd-cols", el);
    // the LMN workbench with every method LMNSolver has (lmn-panel.js, lmn.js); the MVA-B panel below when it is absent
    const LX = window.HeliosLMNPanel ? window.HeliosLMNPanel({ W, el: lmnEl, tk, esc, clock, durText, DAY, hmsShort, parseClock, SRC, LIVE,
      get T0() { return T0; }, craft: () => CRAFT[W.n || n0], bIn: (a, b) => bIn(W.view, a, b), runs: (ds, a, b) => runs(W.view, ds, a, b, true),
      applied: () => { renderSide(); redrawCuts(); W.redraw(); if (FX) FX.update(); }, redraw: () => W.redraw(), renderSide: () => renderSide(), relayout: () => relayout(),
      defaultInterval: () => defaultInterval(), lmnTimes: () => lmnTimes() }) : null;
    // the Formation & topology view (formation.js, recon.js): the four probes and the polynomial reconstruction at an instant
    const FX = window.HeliosFormation ? window.HeliosFormation({ W, tk, esc, clock, hmsShort, parseClock, SRC, LIVE, side, get T0() { return T0; },
      craft: () => CRAFT[W.n || n0], bIn: (a, b) => bIn(W.view, a, b), runs: (ds, a, b) => runs(W.view, ds, a, b, true), moment: () => host.moment(),
      redraw: () => W.redraw(), renderSide: () => renderSide(), relayout: () => relayout() }) : null;

    // ── the subplot editor (Helios's overplot editor): right-click a subplot to hide its lines, overplot others, switch
    //    log y, or set its axis (a line subplot) or color (a spectrogram) limits; a movable card that closes with × or Esc ──
    const plain = (str) => String(str || "").replace(/[_^]\{([^}]*)\}/g, "$1");
    let ed = null;
    $(".fw-over", el).addEventListener("contextmenu", (e) => {
      if (!LIVE) return;
      const r = e.currentTarget.getBoundingClientRect(), row = W.panel.rowAt(e.clientY - r.top);
      if (!row) return;
      e.preventDefault();
      openEditor(row.key, row.letter, e.clientX, e.clientY);
    });
    // a finger has no right button: it opens the editor by resting on the subplot
    let rest = null, from = null;
    const over = $(".fw-over", el), stir = () => { clearTimeout(rest); rest = null; };
    over.addEventListener("pointerdown", (e) => {
      stir(); if (!LIVE || e.pointerType !== "touch" || !e.isPrimary || (W.panel && W.panel.holds)) return;   // (a finger that rests on a handle is about to drag it)
      from = [e.clientX, e.clientY];
      rest = setTimeout(() => { rest = null; const row = W.panel && W.panel.rowAt(from[1] - over.getBoundingClientRect().top); if (row) { W.panel.letGo(); openEditor(row.key, row.letter, from[0], from[1]); } }, 550);
    });
    over.addEventListener("pointermove", (e) => { if (rest && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 9) stir(); });
    for (const ev of ["pointerup", "pointercancel"]) over.addEventListener(ev, stir);
    function closeEditor() { if (ed) { ed.el.remove(); document.removeEventListener("keydown", ed.esc); ed = null; } }
    W.closeEditor = closeEditor;
    function openEditor(key, letter, x, y) {
      closeEditor();
      const box = document.createElement("div");
      box.className = "sp-ed"; box.setAttribute("role", "dialog");
      document.body.appendChild(box);
      ed = { el: box, key, letter, q: "", esc: (e) => { if (e.key === "Escape") closeEditor(); } };
      document.addEventListener("keydown", ed.esc);
      renderEditor();
      const bw = box.offsetWidth, bh = box.offsetHeight;
      box.style.left = `${clamp(x + 8, 8, innerWidth - bw - 8)}px`; box.style.top = `${clamp(y - 20, 8, innerHeight - bh - 8)}px`;
      box.addEventListener("pointerdown", (e) => {                 // drag by the header
        const h = e.target.closest(".sp-h");
        if (!h || e.target.closest("button")) return;
        const s0 = { x: e.clientX, y: e.clientY, l: box.offsetLeft, t: box.offsetTop };
        h.setPointerCapture(e.pointerId);
        const mv = (e2) => { box.style.left = `${clamp(s0.l + e2.clientX - s0.x, 0, innerWidth - 60)}px`; box.style.top = `${clamp(s0.t + e2.clientY - s0.y, 0, innerHeight - 30)}px`; };
        const up = () => { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); };
        h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
      });
      box.addEventListener("click", onEditorClick);
      box.addEventListener("change", onEditorChange);
      box.addEventListener("input", (e) => { if (e.target.matches(".sp-q")) { ed.q = e.target.value; renderEditor(true); } });
    }
    const editOf = (key) => (C.edits = C.edits || {}, C.edits[key] = C.edits[key] || {});
    function tidy(key) {
      const E = C.edits && C.edits[key];
      if (!E) return;
      for (const k of Object.keys(E)) if (E[k] == null || (Array.isArray(E[k]) && !E[k].length)) delete E[k];
      if (!Object.keys(E).length) delete C.edits[key];
    }
    function renderEditor(keepFocus) {
      if (!ed) return;
      const key = ed.key, mission = C.mission, kind = Object.assign({}, kindOf(mission, key), W.view.relabel && W.view.relabel[key]), E = (C.edits && C.edits[key]) || {};
      let h = `<div class="sp-h"><b>(${ed.letter}) ${esc(plain(kind.title))}</b><button class="sp-x" aria-label="Close">×</button></div><div class="sp-b">`;
      if (kind.spec) {
        h += `<p class="sp-t">Colors <span>log₁₀ ${esc(kind.cbar || "flux")}</span></p><div class="sp-row">10^<input class="sp-n" data-z="zLo" type="number" step="1" value="${E.zLo ?? ""}" placeholder="auto">to 10^<input class="sp-n" data-z="zHi" type="number" step="1" value="${E.zHi ?? ""}" placeholder="auto"><button data-act="zauto">Auto</button></div>`;
      } else {
        h += `<label class="sp-c"><input type="checkbox" data-act="log" ${(E.logY ?? !!kind.log) ? "checked" : ""}> log y</label>`;
        h += `<p class="sp-t">Lines</p>` + kind.lines.map((ln, i) => {
          const id = `${key}#${i}`;
          return `<label class="sp-c"><input type="checkbox" data-hide="${id}" ${(E.hide || []).includes(id) ? "" : "checked"}><i style="background:${ln.color}"></i>${esc(plain(ln.label))}</label>`;
        }).join("");
        const mine = new Set(E.over || []), q = ed.q.trim().toLowerCase();
        const cands = [];
        for (const [, keys] of MISSIONS[mission].sections) for (const k of keys) {
          if (typeof k !== "string" || k === key || !KINDS[k] || !has(W.view, mission, k)) continue;
          const kk = Object.assign({}, kindOf(mission, k), W.view.relabel && W.view.relabel[k]);
          if (kk.spec || !kk.lines) continue;
          kk.lines.forEach((ln, i) => {
            const id = `${k}#${i}`, label = `${plain(ln.label)} · ${plain(kk.title)}`;
            if (mine.has(id) || !q || label.toLowerCase().includes(q) || (kk.unit || "").toLowerCase().includes(q)) cands.push({ id, label, unit: kk.unit, on: mine.has(id) });
          });
        }
        cands.sort((p, r) => r.on - p.on);
        h += `<p class="sp-t">Overplot</p><input class="sp-q" type="search" placeholder="Search: density, V_i, E′, nPa…" value="${esc(ed.q)}" aria-label="Search quantities to overplot">`;
        h += `<div class="sp-list">${cands.slice(0, 80).map(c => `<label class="sp-c"><input type="checkbox" data-over="${c.id}" ${c.on ? "checked" : ""}>${esc(c.label)} <em>${esc(c.unit || "")}</em></label>`).join("") || `<p class="sp-note">Nothing in this window matches.</p>`}</div>`;
        h += `<p class="sp-note">A quantity in another unit is drawn against a right-hand axis.</p>`;
        h += `<p class="sp-t">Y range</p><div class="sp-row"><input class="sp-n" data-y="yLo" type="number" value="${E.yLo ?? ""}" placeholder="auto">to<input class="sp-n" data-y="yHi" type="number" value="${E.yHi ?? ""}" placeholder="auto"><button data-act="yauto">Auto</button></div>`;
      }
      h += `<button class="sp-reset" data-act="reset">Reset subplot</button></div>`;
      const pos = ed.el.querySelector(".sp-q") ? ed.el.querySelector(".sp-q").selectionStart : null;
      ed.el.innerHTML = h;
      if (keepFocus) { const qi = ed.el.querySelector(".sp-q"); qi.focus(); if (pos != null) qi.setSelectionRange(pos, pos); }
    }
    function onEditorClick(e) {
      const b = e.target.closest("button");
      if (!b || !ed) return;
      if (b.classList.contains("sp-x")) return closeEditor();
      const E = editOf(ed.key), act = b.dataset.act;
      if (act === "zauto") { E.zLo = E.zHi = null; }
      else if (act === "yauto") { E.yLo = E.yHi = null; }
      else if (act === "reset") { delete C.edits[ed.key]; }
      else return;
      tidy(ed.key); renderEditor(); W.redraw();
    }
    function onEditorChange(e) {
      const x = e.target, d = x.dataset;
      if (!ed || x.matches(".sp-q")) return;
      const E = editOf(ed.key);
      if (d.act === "log") E.logY = x.checked;
      else if (d.hide) { const set_ = new Set(E.hide || []); if (x.checked) set_.delete(d.hide); else set_.add(d.hide); E.hide = [...set_]; }
      else if (d.over) { const set_ = new Set(E.over || []); if (x.checked) set_.add(d.over); else set_.delete(d.over); E.over = [...set_]; }
      else if (d.y || d.z) { const v = x.value.trim() === "" ? null : +x.value; E[d.y || d.z] = isFinite(v) ? v : null; }
      tidy(ed.key);
      if (d.over || d.act === "log") renderEditor();
      W.redraw();
    }

    /** The figure's settings from the window's state, then a redraw on the next frame. */
    function sync() {
      const L = W.lmn, V = W.vdf, f = L.frame;
      C.lmn = f && L.on ? { R: [f.l, f.m, f.n], label: f.label || `LMN (${f.method}, λ₂/λ₃ = ${f.ratio.toFixed(1)})` } : null;
      C.intervalRows = LX ? LX.rows() : null;
      C.marks = (V.on ? V.cuts.map(c => ({ t: c.t, color: c.color })) : []).concat(FX && FX.mark() ? [FX.mark()] : []);
      C.interval = L.panel && (!f || L.draft) && L.range ? (L.mark ? { a: L.range[0], b: L.range[1], live: true } : null)
        : f && L.mark ? { a: f.a, b: f.b, live: false } : null;
      C.bands = W.bands; C.paint = W.paint;
    }
    W.redraw = () => {
      if (queued || !W.n) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; W.drawNow(); });
    };
    W.drawNow = () => { if (W.n && !el.hidden) { lastDraw = performance.now(); ensureLazy(); sync(); W.panel.draw(); placeBadges(); W.note(); gapNote(); if (W.csvWords) W.csvWords(); } };
    /** What is to be said over the figure: the window's own note, as Helios's (Cluster-2's dead CIS; for OMNI, which of its versions the range on show has),
     *  what of its data did not come, and ESA's own warnings for the PEACE data on show, cut to WARN_MOST characters with the rest one click away. Its × hides
     *  it until its text changes (Helios's dismissedNote). Where a request had no answer (data.again) or a short one, a button asks for this window's data
     *  again; the rows that come with it join the figure (hso-late). */
    const WARN_MOST = 240, asking = new Set();               // asking: the craft whose data the button is asking for: another one's button is its own
    // What did not come is asked for once more by the window itself, a minute after that was said, as the view does (hso-live.js): once for each craft, and
    // only where the window still shows it. After that it is the reader's button.
    const AGAIN = 60e3, asked = new Set();
    const askLater = (k, press) => { if (asked.has(k)) return; asked.add(k); setTimeout(() => { if (el.isConnected && !el.hidden && !document.hidden) press(); else asked.delete(k); }, AGAIN); };
    W.note = () => {
      const d = D.craft[W.n], ban = $(".fw-banner", el), ask = $(".fw-ask", ban), full = $(".fw-full", ban), gone = LIVE && SRC.short ? SRC.short(W.n) : "", busy = asking.has(W.n);
      ask.disabled = busy; ask.textContent = busy ? "Asking…" : "Ask again";
      if (!d || d.sv !== W.view.sv) return;                  // its data are being fetched again: what is said of those drawn stays
      const warn = warnText(W.panel.warnings(), isoMs((A.a + A.b) / 2).slice(0, 10)), cut = shorten(warn, WARN_MOST);
      const note = [d.ended ? "" : d.note ? d.note(W.panel.versions) : d.banner, gone, cut].filter(Boolean).map((x, i, all) => (i < all.length - 1 && !/[.!?]$/.test(x) ? `${x}.` : x)).join(" "), hide = !note || W.dismissedNote === note;
      const text = W.fullNote === note && cut !== warn ? note.slice(0, note.length - cut.length) + warn : note;
      ask.hidden = !(busy || d.again || gone);
      if (LIVE && !busy && !ask.hidden) { const k = W.n; askLater(k, () => { if (W.n === k && !ask.hidden && !asking.has(k)) ask.click(); }); }
      full.hidden = cut === warn; full.textContent = text === note ? "Full text" : "Less";
      ban.classList.toggle("plain", !!d.plain && !d.again && !gone);
      W.noteKey = note;
      if (ban.hidden === hide && $(".fw-bt", ban).textContent === text) return;
      $(".fw-bt", ban).textContent = text; ban.hidden = hide;
      W.redraw();                                            // the figure's room changed
    };
    $(".fw-full", el).addEventListener("click", () => { W.fullNote = W.fullNote === W.noteKey ? null : W.noteKey; W.note(); });
    $(".fw-bx", el).addEventListener("click", () => { W.dismissedNote = W.noteKey; W.note(); });
    $(".fw-ask", el).addEventListener("click", async () => {
      const k = W.n;
      asking.add(k); W.note();
      await W.reload(true);
      asking.delete(k); W.note();
      window.dispatchEvent(new CustomEvent("hso-late", { detail: k }));
    });
    if (LIVE) window.addEventListener("hso-live", () => W.note());   // burst data and the groups fetched later come after the window has opened
    // ── the info badges (Helios's BurstIndicatorLayer): beside the bar's "Burst" label where burst is hatched, and beside
    //    the E subplot. A card opens on hover, focus or a click and says what the figure draws there. ──
    const fwBody = $(".fw-body", el), badges = {};
    const ELECTRON_ROWS = /^(n|te|tanis|p|ve|jfpi|jpar|jperp|jdotE|epE|exb[XYZ]|fzE[xyz])$/;
    const hms = (t) => clock(t);
    function infoContent(kind) {
      const I = W.panel.info[kind];
      if (!I) return null;
      if (kind === "e") return {
        title: I.span <= 240 ? "E is the fast-survey field as sampled (32 S/s)" : I.span <= 7200 ? "E is 0.15 s averages of the fast-survey field" : "E is 4.5 s averages of the fast-survey field",
        lines: ["As sampled within ±2 min of range, 0.15 s averages to ±1 h, 4.5 s averages beyond.", "The 8 kHz burst field is not fetched in the browser; it is in the Helios app."],
      };
      const half = A.home ? (A.home[1] - A.home[0]) / 120 : (A.b - A.a) / 120, range = WINDOW_CHOICES.includes(Math.round(half)) ? rangeLabel(Math.round(half)) : `±${span(half * 60)}`;
      const f = I.fetched, lines = [];
      if (I.tier === "survey") {
        lines.push("Every subplot is fast survey: B as 4.5 s averages, the FPI moments and spectrograms at 4.5 s.", "Burst has B at 128 Hz, ion moments at 150 ms and electron moments at 30 ms.");
      } else if (I.tier === "reduced") {
        if (I.keys.includes("b")) lines.push("B: 0.15 s averages of the 128 Hz burst field.");
        if (I.keys.some(k => ELECTRON_ROWS.test(k))) lines.push("Electron moments, and what comes from them (J, J·E′, E′): 0.15 s averages of the 30 ms burst.");
        lines.push("At full burst: the ion moments (150 ms) and the energy spectrograms.");
      }
      if (f && I.beyond.length && I.tier !== "survey") lines.push(`This page fetches burst for ${hms(f[0])}–${hms(f[1])} UTC, ten minutes either side of the moment. Hatched stretches outside it are drawn from fast survey.`);
      const out = {
        hatch: true,
        title: I.tier === "survey" ? `Burst isn't loaded at ${range}` : I.tier === "reduced" ? `Burst is averaged at ${range}` : f ? `Burst outside ${hms(f[0]).slice(0, 5)}–${hms(f[1]).slice(0, 5)} isn't loaded` : "Some burst isn't loaded",
        lines, hint: I.tier !== "native" ? "Burst is drawn as sampled once the view is under 5 minutes (drag across the figure to zoom), or at ±10 min or less." : null,
      };
      if (I.tier !== "native") out.force = { label: "Draw burst at full resolution now", note: "For this window, until its range is changed.",
                                             go: () => { A.fullBurst = true; W.redraw(); } };
      if (I.beyond.length) {                               // burst this page has not fetched: the moment that would bring it
        const c = (A.a + A.b) / 2, seg = I.beyond.slice().sort((p, q) => Math.abs(clamp(c, p[0], p[1]) - c) - Math.abs(clamp(c, q[0], q[1]) - c))[0];
        const bh = SRC.burstHalf || 600;                       // the middle of a short stretch; in a long one, the reach nearest the view
        const tc = Math.round(seg[1] - seg[0] <= 2 * bh ? (seg[0] + seg[1]) / 2 : clamp(c, seg[0] + bh, seg[1] - bh));
        out.action = { label: `Load ${hms(tc)} UTC as the moment`, note: "The page reloads on that moment, with burst ten minutes either side of it.",
                       go: () => { const u = new URL(location.href); u.searchParams.set("t", new Date(T0 + tc * 1000).toISOString().replace(/\.\d+Z$/, "Z")); goTo(u); } };
      }
      return out;
    }
    function fillCard(kind, card) {
      const c = infoContent(kind);
      card.textContent = "";
      if (!c) return false;
      const add = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; card.appendChild(x); return x; };
      const h = add("p", "fi-t");
      if (c.hatch) h.appendChild(Object.assign(document.createElement("i"), { className: "fi-hatch" }));
      h.appendChild(document.createTextNode(c.title));
      for (const ln of c.lines) add("p", "fi-l", ln);
      if (c.hint) add("p", "fi-h", c.hint);
      for (const act of [c.force, c.action]) if (act) { add("button", "fi-go", act.label).addEventListener("click", () => { act.go(); card.hidden = true; }); add("p", "fi-h", act.note); }
      return true;
    }
    function badgeFor(kind) {
      if (badges[kind]) return badges[kind];
      const b = Object.assign(document.createElement("button"), { className: "fw-info", type: "button", textContent: "i" });
      b.setAttribute("aria-label", kind === "burst" ? "About the burst data in this figure" : "About the electric field in this figure");
      const card = Object.assign(document.createElement("div"), { className: "fw-info-card", hidden: true });
      card.setAttribute("role", "note");
      fwBody.append(b, card);
      let inside = 0, timer = null;
      const open = () => {
        clearTimeout(timer);
        if (!fillCard(kind, card)) return;
        card.hidden = false;
        const bw = fwBody.clientWidth, bh = fwBody.clientHeight, x = b.offsetLeft + 6, y = b.offsetTop + 6, cw = card.offsetWidth, ch = card.offsetHeight;
        card.style.left = `${Math.min(Math.max(4, x + 8 - cw), Math.max(4, bw - cw - 4))}px`;
        card.style.top = `${ch > bh - y - 8 && y - 8 > bh - y - 8 ? Math.max(4, y - 8 - ch) : y + 8}px`;   // under the badge, or over it low in the figure
      };
      const close = (now) => { clearTimeout(timer); timer = setTimeout(() => { if (!inside) card.hidden = true; }, now ? 0 : 300); };
      for (const x of [b, card]) {
        x.addEventListener("pointerenter", () => { inside++; open(); });
        x.addEventListener("pointerleave", () => { inside = Math.max(0, inside - 1); close(); });
        x.addEventListener("pointerdown", (e) => e.stopPropagation());
      }
      b.addEventListener("click", (e) => { e.stopPropagation(); if (card.hidden) open(); else { inside = 0; close(true); } });
      b.addEventListener("focus", open);
      b.addEventListener("blur", () => close());
      return (badges[kind] = { b, card });
    }
    function placeBadges() {
      const I = W.panel.info;
      for (const kind of ["burst", "e"]) {
        if (!I[kind]) { if (badges[kind]) { badges[kind].b.hidden = true; badges[kind].card.hidden = true; } continue; }
        const { b } = badgeFor(kind);
        b.hidden = false; b.style.left = `${I[kind].x - 6}px`; b.style.top = `${I[kind].y - 6}px`;
      }
    }
    /** Live MMS: the HPCA, EDP and DSP groups are fetched when a row first needs them, merged into the probe's data. */
    function ensureLazy() {
      if (!LIVE || CRAFT[W.n].mission !== "mms") return;
      const n = W.n, Cd = D.craft[n];
      if (!Cd) return;
      Cd.lazyDone = Cd.lazyDone || {}; Cd.lazyBusy = Cd.lazyBusy || {};
      const groups = new Set((C.stack || []).map(k => KINDS[k] && KINDS[k].lazy).filter(Boolean));
      for (const g of groups) {
        if (Cd.lazyDone[g] || Cd.lazyBusy[g]) continue;
        Cd.lazyBusy[g] = true;
        SRC.lazy(n, g).then((r) => {
          Object.assign(Cd.sv, r.sets);
          for (const [k, S] of Object.entries(r.sets)) { cadence(S); if (S.etab) Cd.erange[k] = edges([S]); }
          if (r.burst) {
            Cd.extraBu = Object.assign(Cd.extraBu || {}, r.burst);
            if (Cd.bu) Object.assign(Cd.bu, r.burst);
            for (const [k, B] of Object.entries(r.burst)) {
              cadence(B);
              const t = B.t, out = [];
              if (t.length) { let st = t[0]; for (let i = 1; i < t.length; i++) if (t[i] - t[i - 1] > Math.max(1, B.gap)) { out.push([st, t[i - 1] + B.dt]); st = t[i]; } out.push([st, t[t.length - 1] + B.dt]); }
              Cd.segs[k] = Cd.bu ? out : [];
              Cd.burstSegs = Object.assign(Cd.burstSegs || {}, { [k]: out });
            }
          }
          Cd.lazyDone[g] = true;
          if (W.n === n && D.craft[n] === Cd) { Object.assign(W.view, { sv: Cd.sv, bu: Cd.bu, segs: Cd.segs, erange: Cd.erange, lazyDone: Cd.lazyDone }); renderSide(); W.redraw(); }
        });
      }
    }
    /** The figure's rows and these, in their default places. */
    W.stackWith = (more) => { const def = MISSIONS[C.mission].stack; return more.every(q => C.stack.includes(q)) ? C.stack : def.filter(q => C.stack.includes(q) || more.includes(q)).concat(C.stack.filter(q => !def.includes(q))); };
    /** The rows of the figure whose records are still on their way (loadMission's C.due): asked for, and not shown yet. */
    W.awaited = () => {
      const due = (D.craft[W.n] || {}).due || [], then = Object.assign({}, W.view, { sv: Object.fromEntries(due.map(ds => [ds, { t: [0] }])) });
      return due.length ? [...new Set([...W.dropped || [], ...C.stack])].filter(q => !has(W.view, C.mission, q) && has(then, C.mission, q)) : [];
    };
    // a late record set (loadMission): the default rows it carries come back to the figure, unless the reader chose others
    window.addEventListener("hso-late", (e) => {
      const Cd = D.craft[W.n];                              // (perhaps fetched again for another window on this craft: that data here too)
      if (e.detail !== W.n || !Cd) return;
      Object.assign(W.view, { sv: Cd.sv, bu: Cd.bu, segs: Cd.segs, erange: Cd.erange, kind: Cd.kind, relabel: Cd.relabel || null, lazyDone: Cd.lazyDone || null });
      W.note();
      const back = [...W.dropped || []].filter(q => has(W.view, C.mission, q));
      if (back.length) { C.stack = W.stackWith(back); back.forEach(q => W.dropped.delete(q)); }
      renderSide(true); W.redraw();
    });
    W.rangeText = () => {
      const ch = W.view.span ? IDX_CHOICES : WINDOW_CHOICES, menu = $(".fw-range .pick-menu", el);
      if (menu.dataset.set !== String(ch)) { menu.innerHTML = ch.map(m => `<button role="option" data-m="${m}">${rangeLabel(m)}</button>`).join(""); menu.dataset.set = String(ch); }
      const s = (A.b - A.a) / 2, m = ch.find(x => Math.abs(x * 60 - s) < 1);
      $(".fw-rb span", el).textContent = m ? rangeLabel(m) : `±${span(s)}`;
      $$("[data-m]", el).forEach(o => o.setAttribute("aria-selected", String(+o.dataset.m === m)));
      // Helios's reset: shown only while the window is trimmed inside its ±window
      const h = A.home;
      $(".fw-reset", el).hidden = !h || (Math.abs(A.a - h[0]) < 0.01 && Math.abs(A.b - h[1]) < 0.01);
    };
    /** Show and hide the side panels; a floating window grows or shrinks by what they take. */
    function relayout() {
      const ncol = Math.max(1, Math.min(3, W.vdf.cuts.length));
      side.hidden = !W.sideOpen; lmnEl.hidden = !W.lmn.panel; vdfEl.hidden = !W.vdf.on;
      vdfEl.style.setProperty("--cols", ncol);
      $(".fw-cuts", el).hidden = !W.vdf.on;
      $(".fw-sb", el).setAttribute("aria-pressed", String(W.sideOpen));
      const extra = (W.sideOpen ? 220 : 0) + (W.lmn.panel ? 320 : 0) + (W.vdf.on ? 250 * ncol : 0) + (FX && FX.on ? FX.width : 0), dw = extra - W.extra;
      if (dw) {
        // A window held to the screen's width takes less than it asks for: keep what it took, or closing a panel
        // later shrinks it by more than it grew (the Formation view was left clipped, 2026-11-14).
        const w0 = W.r && W.r.w;
        host.widen(W, dw);
        W.extra = Number.isFinite(w0) && Number.isFinite(W.r && W.r.w) ? W.extra + (W.r.w - w0) : extra;
      }
      W.redraw();
    }

    // ── the craft ──
    function pickerMenu() {
      const fam = CRAFT[W.n || n0].family;
      $(".fw-pick .pick-menu", el).innerHTML = fam.map(k => CRAFT[k]
        ? `<button role="option" data-n="${k}" style="--c:${CRAFT[k].col}" aria-selected="${String(k) === String(W.n)}"><i class="sw"></i>${CRAFT[k].name}</button>`
        : `<button role="option" disabled title="In the app; the demo carries ${CRAFT[fam.find(x => CRAFT[x])].name}" style="--c:#555"><i class="sw"></i>${k}</button>`).join("");
    }
    /** The window's craft: the one picked last. Its data can take a minute to come, and those of a craft picked before it can come after them: a change that is
     *  no longer the latest does nothing more, and is done when the latest is. Going back to the craft on show drops the one on its way. */
    W.setCraft = (k) => {
      const was = W.going;
      if (was && was.k === k) return was.p;
      if (was && was.stopCard) was.stopCard();
      const me = W.going = { k };
      return (me.p = change(k, me).finally(() => { if (W.going === me) W.going = null; }));
    };
    /** The words over the figure: a mission that has ended (MAVEN after 2025-12-06) says so in place of empty panels. */
    const overFigure = (data) => {
      const busy = $(".panel-loading", el);
      busy.classList.toggle("ended", !!data.ended);
      if (data.ended) busy.textContent = data.ended;
      busy.hidden = !data.ended;
    };
    async function change(k, me) {
      // data that stayed short are not kept: they are asked for again, also where the window has this craft already, and so is a flag that did not come
      const old = D.craft[k], again = !!(old && LIVE && (old.again || (SRC.short && SRC.short(k))));
      if (k === W.n && !again) { overFigure(old || {}); return; }
      const back = again ? SRC.forget(k) : null;
      if (again) { delete D.craft[k]; W.dismissedNote = null; }
      const Cr = CRAFT[k], busy = $(".panel-loading", el);
      const first = W.n ? null : (W.first = { mission: Cr.mission, says: "The data are still loading. The subplots will be listed here." });   // what the tools say until the window has data
      if (first) renderSide();
      // (an MMS probe whose data began before the window opened, at the address's asking: its own fetches listed too)
      if (!D.craft[k]) { busy.hidden = false; busy.classList.remove("ended"); me.stopCard = fetchCard(busy, Cr.name, ...(Cr.mission === "mms" && SRC && SRC.early && SRC.early(k) ? [new RegExp(`^MMS${k} `), 0] : Cr.mission === "omni" ? [null, 0] : [])); }
      try { if (Cr.mission === "mms") await loadCraft(D, k); else await loadMission(D, k); }
      catch (e) {
        if (again) { D.craft[k] = old; back(); }              // what there was stays, and what is said of it
        if (!D.craft[k]) {
          if (W.going !== me) return W.going && W.going.p;
          if (me.stopCard) me.stopCard();
          busy.textContent = `${Cr.name}${/s$/.test(Cr.name) ? "'" : "'s"} data could not be loaded.`; busy.hidden = false;
          if (first) { first.says = busy.textContent; renderSide(); }
          if (LIVE) {                                         // the reader can ask again
            busy.classList.add("ended");
            const b = Object.assign(document.createElement("button"), { type: "button", className: "fw-again", textContent: "Ask again" });
            b.addEventListener("click", () => W.setCraft(k));
            busy.appendChild(b);
            askLater(k, () => { if (b.isConnected && !busy.hidden) b.click(); });
          }
          if (!W.n) { const pb = $(".fw-pb", el); pb.style.setProperty("--c", Cr.col); $("span", pb).textContent = Cr.name; el.setAttribute("aria-label", `${Cr.name} data`); }   // a window opened on it still says whose it is
          return;
        }
      }
      if (W.going !== me) return W.going && W.going.p;
      if (me.stopCard) me.stopCard();
      const data = D.craft[k];
      overFigure(data);
      const newMission = !W.n || CRAFT[W.n].mission !== Cr.mission;
      Object.assign(W.view, { n: k, sv: data.sv, bu: data.bu, segs: data.segs, erange: data.erange, kind: data.kind, relabel: data.relabel || null, lazyDone: data.lazyDone || null, span: host.app ? null : data.span || null });
      W.n = k;
      if (newMission || LIVE) {                              // live: only the subplots that probe has data for that day
        C.mission = Cr.mission; C.stack = MISSIONS[Cr.mission].stack.slice();
        if (LIVE) { const all = C.stack, kept = all.filter(q => has(W.view, Cr.mission, q)); if (kept.length) C.stack = kept; W.dropped = new Set(all.filter(q => !C.stack.includes(q))); }
        if (Cr.mission !== "mms") W.vdf.on = false;
        if (NO_ANALYSIS.has(Cr.mission)) { W.lmn.panel = false; W.paint = null; W.bands = []; W.tab = "figure"; }
      }
      // a frame belongs to the craft it was solved on (Helios keys it by craft): a new craft starts in GSE
      Object.assign(W.lmn, { frame: null, draft: false, error: null });
      if (W.lmn.range) W.lmn.range = null;
      el.setAttribute("aria-label", `${Cr.name} data`);
      W.note();
      if (again) window.dispatchEvent(new CustomEvent("hso-late", { detail: k }));
      const pb = $(".fw-pb", el);
      pb.style.setProperty("--c", Cr.col); $("span", pb).textContent = Cr.name;
      pickerMenu();
      if (W.lmn.panel) defaultInterval();
      if (!host.app && (data.span || W.spanned) && newMission) {   // into or out of a window with its own span: its default range
        const c = host.moment(), [a2, b2] = data.span ? [c - data.wm * 60, c + data.wm * 60] : host.span();
        W.spanned = !!data.span; A.home = [a2, b2]; A.setFocus(a2, b2); A.home = [A.a, A.b];
      }
      renderSide(); renderLMN(); relayout();
      await loadCuts();
      if (W.going !== me) return W.going && W.going.p;
      host.onCraft && host.onCraft(W);
    }

    // ── the tools sidebar: Figure | Analysis (HSOScreen.modularitySidebar) ──
    const avail = (k) => has(W.view, C.mission, k);
    const usable = (keys) => keys.filter(avail).length >= 0.75 * keys.length;
    const sameKeys = (p, q) => p.length === q.length && p.every((x, i) => x === q[i]);
    function smoothNote() {
      const t = [];
      if (W.n) for (const [S, i0, i1] of runs(W.view, "dis", A.a, A.b, true)) for (let i = Math.max(1, i0); i < Math.min(S.t.length, i1); i++) t.push(S.t[i] - S.t[i - 1]);
      t.sort((p, q) => p - q);
      if (t.length < 4) return `Boxcar mean over ${C.smoothW} samples; spectrograms unaffected.`;
      const s = t[t.length >> 1] * C.smoothW;
      return `Boxcar mean over ${C.smoothW} samples ≈ ${s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1)} s`}. Edges keep raw values; spectrograms unaffected.`;
    }
    function lmnStatus() {
      if (LX) return LX.status();
      const f = W.lmn.frame;
      return `${f.method}${f.ratio >= 10 ? " · normal well determined" : " · normal poorly determined"}${f.native ? "" : " · from the displayed B"}${W.lmn.on ? " · in use on the figure" : " · kept, figure in GSE"}`;
    }
    function vdfOptionsHTML() {
      const V = W.vdf, lmnOn = !!(W.lmn.frame && W.lmn.on);
      const match = VDF_PRESETS.find(p => VDF_OPTS.every(([k]) => p.v[k] === V[k]));
      const last = VDF_PRESETS.find(p => p.id === V.preset) || VDF_PRESETS[0];
      const changed = match ? [] : [...new Set(VDF_OPTS.filter(([k]) => last.v[k] !== V[k]).map(([, label]) => label))];
      let h = `<p class="tk-h3">VDF options</p>`;
      if (HAS_CRESCENT) h += `<button class="tk-btn tk-cres" data-act="crescent" title="${esc(CRESCENT_HELP)}">Show the Burch crescent<small>13:07:02.195 · B-aligned · ±15×10³ km/s</small></button>`;
      h += tk.opt("Preset", tk.sel('data-vdf="preset"', [...VDF_PRESETS.map(p => [p.id, p.name]), ["torbert", "Torbert et al. 2018 (electrons) · in the app", true],
        ["wang", "Wang et al. 2019 (ions) · in the app", true], ...(match ? [] : [["custom", `${last.name} · modified`]])], match ? match.id : "custom"), "auto");
      if (!match) h += tk.note(`Modified from ${last.name}: ${changed.join(", ")}.`, true);
      else if (match.id === "burch") h += tk.note("The demo's crescent recipe: B-aligned, axes ±15×10³ km/s, colors 10⁻³⁰–10⁻²⁵ s³/cm⁶; the rest as App default.");
      h += tk.opt("frame", tk.sel('data-vdf="frame"', [["instrument", lmnOn ? "LMN" : "DBCS"], ["gse", "GSE"], ["gsm", "GSM"], ["fac", "B-aligned"]], V.frame), "v");
      if (V.frame === "instrument") h += tk.note(lmnOn ? "LMN is the window's own frame (the LMN toggle)." : "DBCS — the instrument's own frame, a few degrees from GSE (not GSE).");
      else if (V.frame === "fac") h += tk.note("V∥, V⊥1, V⊥2 from B and the bulk velocity at the record.");
      else h += tk.note(`${V.frame === "gse" ? "Rotated from DBCS" : "DBCS → GSE, then GSE → GSM about X"}; Helios uses the MEC attitude, this demo the rotation FGM's DMPA and GSE data give (3.9° on MMS2).`);
      h += `<p class="tk-h4">Electrons</p>`;
      h += tk.opt("contours", tk.sel('data-vdf="contours"', [[0, "none"], [4, "4"], [8, "8"], [12, "12"], [16, "16"]], V.contours), "v");
      h += tk.opt("slice time", tk.sel('data-vdf="records"', [1, 2, 4, 8].map(k => [k, k > 1 ? `${k * 30} ms (${k} rec)` : "30 ms"]), V.records), "v");
      h += tk.opt("smoothing", `<input type="range" min="0" max="3" step="0.5" value="${V.sigma}" data-vdf="sigma" class="tk-range" aria-label="Electron smoothing σ"><span class="tk-unit mono">${V.sigma > 0 ? `σ ${V.sigma.toFixed(1)}` : "off"}</span>`, "v");
      const adv = [V.vmax !== 25000, !V.subtract, V.zlo !== -31 || V.zhi !== -25].filter(Boolean).length, open = W.open.has("vdfadv");
      h += `<button class="tk-adv${open ? " open" : ""}" data-act="toggle" data-key="vdfadv" aria-expanded="${open}" title="Axes, what is subtracted, product and colors"><i></i>Advanced${adv ? `<em>· ${adv} changed</em>` : ""}</button>`;
      if (open) {
        const kms = (v) => `${v / 1000} ×10³ km/s`;
        h += `<p class="tk-h4">Electrons</p>`
          + tk.opt("axes ±v", tk.sel('data-vdf="vmax"', [[25000, `default · ${kms(25000)}`], ...[2000, 3000, 5000, 8000, 10000, 15000, 20000, 40000, 60000].map(v => [v, kms(v)])], V.vmax), "v")
          + tk.opt("subtract", tk.sel('data-vdf="subtract"', [["1", "electron bulk V"], ["0", "none · s/c frame"]], V.subtract ? "1" : "0"), "v")
          + tk.opt("colors", tk.sel('data-vdf="colors"', [["-31,-25", "default · 10⁻³¹–10⁻²⁵"], ["-30,-25", "10⁻³⁰–10⁻²⁵"], ["-29,-25", "10⁻²⁹–10⁻²⁵"], ["-28,-25", "10⁻²⁸–10⁻²⁵"]], `${V.zlo},${V.zhi}`), "v")
          + tk.opt("product", tk.sel("disabled", [["cut", "cut"]], "cut"), "v") + tk.note("The reduced ∫f dv₃ product is in the app.");
      }
      return h;
    }
    /** The subplots to choose from, instrument by instrument, and the presets. */
    function plotsHTML(mission, mms, M) {
      const Cd = D.craft[W.n], part = !!(LIVE && Cd && (Cd.again || (SRC.short && SRC.short(W.n))));   // (something did not come: a row without data may be of it)
      const cur = M.presets.findIndex(([, keys]) => sameKeys(keys.filter(avail), C.stack));
      let h = `<section class="tk-sec">${tk.h("Plot selection", `${C.stack.length} selected`)}`
        + tk.opt("Preset", tk.sel('data-fig="preset"', [...M.presets.map(([name, keys], i) => [i, usable(keys) ? name : `${name} · in the app`, !usable(keys)]), ...(cur < 0 ? [["custom", "Custom"]] : [])], cur < 0 ? "custom" : cur), "auto");
      // a row whose source changes from window to window has its name from the window (Geotail's CPI: `own`)
      const nameOf = (k) => { const r = W.view.relabel && W.view.relabel[k]; return (r && r.own ? r : kindOf(mission, k)).title; };
      for (const [title, keys] of M.sections) {
        const gaps = mms && title === "FPI";
        const body = keys.map(k => (typeof k === "string" && avail(k)
          ? tk.ck(`data-kind="${k}"`, nameOf(k), C.stack.includes(k))
          : tk.ck("", typeof k === "string" ? kindOf(mission, k).title : k.title, false, typeof k === "string" && part ? "No data loaded for it in this window." : "In the app — this demo does not carry its data", true))).join("")
          + (mms && title === "Currents" && C.stack.some(k => /^(jfpi|jpar|jperp)$/.test(k)) ? J_NOTES.map(x => tk.note(x)).join("") : "")
          + keys.filter(k => C.stack.includes(k)).map(k => { const S = ((W.view && W.view.sv) || {})[kindOf(mission, k).spec]; return S && S.energies ? tk.note(S.energies) : ""; }).join("");   // (what is known of a spectrogram's energies)
        // why FPI's lines stop, under the group's name also while it is folded
        h += tk.dis(`g:${title}`, title, W.open.has(`g:${title}`), body) + (gaps ? `<p class="tk-note" data-live="gaps" hidden></p>` : "");
      }
      return h + `</section>`;
    }
    /** The panel. Until the window has its first data (W.n is 0), and when they do not come, nothing tells which subplots it can draw: a line says so in
     *  their place, and the Analysis tab is closed. What needs no data can be set already. */
    function sideHTML() {
      const here = !!W.n, mission = here ? C.mission : W.first.mission, mms = mission === "mms", M = MISSIONS[mission];
      // the solar-wind monitors, OMNI and the indices are context: figure tools only, no LMN, cuts or boundary painting
      const figureOnly = NO_ANALYSIS.has(mission);
      if (figureOnly) W.tab = "figure";
      const tab = here ? W.tab : "figure";
      let h = figureOnly ? "" : tk.seg("data-tab", [["figure", "Figure"], ["analysis", "Analysis", here ? "" : "The analysis tools open with the data."]], tab);
      if (tab === "figure") {
        h += `<section class="tk-sec">${tk.h("Display")}`
          + (mms ? tk.ck('data-fig="coverage"', "Fast/Burst coverage bar", C.coverage, "The fast and burst data coverage, drawn above the stack") : "")
          + tk.ck('data-fig="tracker"', "Value tracker", C.tracker, "The gray hover line that reads every subplot's value at the cursor")
          + (C.tracker && W.vdf.on ? tk.note("Hidden while VDF cuts are up, so it does not fight their lines.") : "") + `</section>`;
        h += here ? plotsHTML(mission, mms, M) : `<section class="tk-sec">${tk.h("Plot selection")}${tk.note(esc(W.first.says))}</section>`;
        const active = [mms && C.spintone, C.outliers, mms && C.smooth].filter(Boolean).length;
        h += `<section class="tk-sec">${tk.h("Corrections", `${active} active`)}`;
        if (mms) h += tk.ck('data-fig="spintone"', "Spin-tone correct Vₑ", C.spintone, "Subtract the FPI spin-tone estimate from Vₑ; J, J·E′ and V⊥ follow")
          + (C.spintone ? tk.note("Vₑ − FPI spin-tone estimate; J, J·E′, V⊥ follow.") : "");
        h += tk.ck('data-fig="outliers"', "Remove outliers", C.outliers, "Drop instrumental spikes from the line quantities")
          + (C.outliers ? tk.note("Drops samples >10σ from a rolling median (σ from the median absolute deviation). Each one is a gap in its line. Runs longer than 3 samples are kept, so jets survive. B and spectrograms untouched.") : "");
        if (mms) {
          h += tk.ck('data-fig="smooth"', "Smooth traces", C.smooth, "Boxcar-smooth the line quantities on the figure; spectrograms are unaffected");
          if (C.smooth) h += tk.opt("Width", tk.sel('data-fig="smoothW"', [3, 5, 10, 20, 30, 50, 100].map(w => [w, String(w)]), C.smoothW) + `<span class="tk-unit">samples</span>`) + tk.note(smoothNote());
          h += tk.ck("", "Partial e⁻ moments", false, "In the app: electron moments integrated from a DES energy channel upward", true);
        }
        h += `</section>`;
      } else {
        h += `<section class="tk-sec">${tk.h("Analysis panels")}`
          + tk.sw('data-an="lmn"', "LMN frame", W.lmn.panel, "The LMN frame workbench beside the figure: calculate a frame, apply a saved one, or enter axes");
        if (!W.lmn.panel) h += W.lmn.error ? tk.note(esc(W.lmn.error), true) : W.lmn.frame ? tk.note(lmnStatus()) : "";
        if (mms && FX) h += FX.sideHTML();
        if (mms) {
          h += tk.sw('data-an="vdf"', "VDF cuts", W.vdf.on, "Velocity-distribution cuts beside the figure, one column per cut");
          if (!W.vdf.on && HAS_CRESCENT) h += tk.link("crescent", "Show the Burch crescent · 13:07:02.195", CRESCENT_HELP);
          if (W.vdf.on) h += `<div class="tk-ind">${tk.note("Cuts attach to the right, one column each. Add a species with + Add above them; drag a cut's numbered line on the figure, or type its time in its column. FPI cuts need burst; HPCA uses survey.")}${vdfOptionsHTML()}</div>`;
          h += tk.sw("", "HPCA TOF", false, "In the app: the TOF workbench beside the figure", true)
            + tk.sw("", "Modified Alfvén", false, "In the app: V_out from the painted inflow regions, HPCA mass densities and B_L (Cassak & Shay 2007)", true);
        } else if (mission === "c4") h += tk.sw("", "VDF cuts", false, "In the app: Cluster CIS 3-D distributions (CODIF H⁺, He⁺, O⁺; HIA)", true);
        h += `</section>`;
        h += `<section class="tk-sec">${tk.h("Boundary layers", W.bands.length ? `${W.bands.length} painted` : "")}<p class="tk-sub">Region to paint</p><div class="tk-regions">`
          + REGIONS.map(r => `<button class="tk-region${W.paint === r.key ? " on" : ""}${r.key === "llbl" || r.key === "msbl" ? " half" : ""}" data-act="paint" data-kind="${r.key}" style="--c:${r.color}" title="${W.paint === r.key ? `Painting ${r.name} — click again to stop` : `Paint ${r.name}: pick it, then drag across the figure`}"><i></i><span>${r.name}</span>${W.paint === r.key ? "<b>✓</b>" : ""}</button>`).join("")
          + `</div>` + tk.note(W.paint ? `${REGION[W.paint].name} selected · drag across the figure to paint. Click it again to stop.` : "Pick a region, then drag across the figure to paint it.");
        if (W.bands.length) h += W.bands.map((b, i) => `<div class="tk-band"><i style="background:${REGION[b.kind].color}"></i><span><b>${REGION[b.kind].name}</b><em>${hmsShort(b.a)}–${hmsShort(b.b)} UTC</em></span><button data-act="band-x" data-i="${i}" aria-label="Remove this ${REGION[b.kind].name} region" title="Remove this region">×</button></div>`).join("")
          + tk.link("bands-clear", "Clear all", "Remove every painted region from this window");
        h += `</section>`;
      }
      h += tk.dis("data", "Data · in this page", W.open.has("data"),
        tk.note(LIVE ? `Fetched live from CDAWeb (HAPI) and SSCWeb for this moment: ${(D.bytes / 1e6).toFixed(1)} MB so far. Survey data for four hours, burst data within ${SRC.burstHalf / 60} minutes of the moment, electron, ion and HPCA distributions around each VDF cut, and HPCA, EDP and DSP data when a subplot first needs them.`
          : `Cut down from public Level 2 data for this demo and loaded with the page: ${(D.bytes / 1e6).toFixed(1)} MB so far. Helios fetches any window live and keeps saved events and pinned windows on disk.`));
      return h;
    }
    /** stay: nobody pressed anything here, so a reader who is in the tools by keyboard stays at the same control. */
    function renderSide(stay = false) {
      if (!W.sideOpen) return;
      const top = side.scrollTop, at = stay && side.contains(document.activeElement) ? document.activeElement : null, what = (x) => x.tagName + JSON.stringify(x.dataset);
      side.innerHTML = sideHTML(); side.scrollTop = top; gapNote();
      const same = at && [...side.querySelectorAll(at.tagName)].find(x => what(x) === what(at));
      if (same) same.focus({ preventScroll: true });
    }
    /** The tools' note on FPI's records without a moment, for the range on show (Helios's FPIMoments.note). */
    function gapNote() {
      const p = side.querySelector("[data-live=gaps]");
      if (p) { p.textContent = gapLine(W.panel.momentless()); p.hidden = !p.textContent; }
    }

    // ── the LMN frame workbench (MVABSidePanel), with Helios's one-spacecraft method MVA-B ──
    function defaultInterval() {
      const mp = W.bands.find(b => b.kind === "mpBL" && b.a >= A.a && b.b <= A.b);
      W.lmn.range = mp ? [mp.a, mp.b] : [A.a + (A.b - A.a) / 3, A.a + 2 * (A.b - A.a) / 3];
    }
    function entryHTML() {
      const L = W.lmn, r = L.range, mp = W.bands.find(b => b.kind === "mpBL");
      let h = tk.seg("data-entry", [["calculate", "Calculate"], ["saved", "Saved frame", "In the app: frames saved for this craft and those from other panels"], ["manual", "Enter axes", "In the app: type L, M and N in GSE"]], "calculate");
      h += `<div class="tk-col"><p class="tk-l2">Method</p><select data-lmn="method" title="How Apply LMN solves the axes"><optgroup label="One spacecraft"><option selected>MVA-B</option></optgroup></select>`
        + `<p class="tk-note">The other methods — MVA-B with ⟨B⟩·N = 0, MVA-E, MFR, the velocity and current variances and the four-spacecraft MDD family — are in the app.</p></div>`;
      h += `<div class="tk-col"><div class="tk-row"><b class="tk-h2">Calculation interval</b>${r ? `<span class="tk-sup">${DAY} · UTC</span>` : ""}</div>`;
      if (r) h += `<div class="tk-times"><label><span class="tk-l2">Start</span><input class="tk-time" data-lmn="start" value="${clock(r[0], true)}" spellcheck="false" title="UTC — HH:mm:ss, or HH:mm:ss.sss. Press Return to apply."></label>`
        + `<label><span class="tk-l2">End</span><input class="tk-time" data-lmn="end" value="${clock(r[1], true)}" spellcheck="false" title="UTC — HH:mm:ss, or HH:mm:ss.sss. Press Return to apply."></label></div>`
        + `<p class="tk-sup tk-dur">${durText(r[1] - r[0])} selected</p>`
        + (mp && !(Math.abs(mp.a - r[0]) < 1e-3 && Math.abs(mp.b - r[1]) < 1e-3) ? tk.link("lmn-painted", "↔ Use the painted magnetopause", "Set the interval to the Magnetopause BL region painted on the figure") : "");
      else h += tk.link("lmn-place", "⊕ Place the interval on the figure", "Put the black handles on B");
      h += tk.ck('data-lmn="mark"', "Mark interval on B", L.mark, "Show the calculation interval's handles on B — what the method reads — and the applied interval after")
        + tk.note("Reads magnetic field (FGM).") + `</div>`;
      h += `<div class="tk-col"><button class="tk-primary" data-act="lmn-apply"${r ? "" : " disabled"} title="${r ? "Solve MVA-B over the calculation interval and apply it" : "Place the calculation interval first"}">Apply LMN</button>`
        + (L.error ? `<p class="tk-err">⚠ ${esc(L.error)}</p>` : "")
        + tk.note(L.frame ? "Apply replaces the active frame once the calculation succeeds." : "The figure stays in GSE until the calculation succeeds.") + `</div>`;
      h += tk.dis("lmnhelp", "Method & interval help", W.open.has("lmnhelp"),
        tk.note("Variance of B: L the maximum, N the minimum.") + tk.note("Sonnerup & Cahill 1967; Sonnerup & Scheible 1998")
        + tk.note("Drag the black handles on B — what this method reads — or type the times. Apply LMN solves the frame and rotates the figure into it.")
        + tk.note("Signs follow N_x ≥ 0, L_z ≥ 0 — natural on the dayside, arbitrary in the tail. Flip L or Flip N after applying to match a paper."));
      return h;
    }
    function appliedHTML(f) {
      const L = W.lmn, good = f.ratio >= 10, sep = f.tangent >= 3;
      let h = `<div class="tk-col"><div class="tk-row"><span class="tk-l2">Active frame</span><b class="${L.on ? "gold" : "tk-sup"}">${L.on ? "In use on the figure" : "Kept · figure in GSE"}</b></div>`
        + `<p class="tk-big">${f.method}</p><p class="tk-sup">${DAY} · UTC</p><p class="tk-val">${hmsShort(f.a)}–${hmsShort(f.b)} · ${durText(f.b - f.a)}</p>`
        + tk.ck('data-lmn="mark"', "Show the interval on the figure", L.mark, "The dashed edges of the interval this frame was calculated over, on B. Off hides them; the frame stays applied.") + `</div>`;
      const cautions = [];
      if (!good) cautions.push(["Normal poorly determined", `λ₂/λ₃ = ${f.ratio.toFixed(1)}`]);
      if (!sep) cautions.push(["L and M mix", `λ₁/λ₂ = ${f.tangent.toFixed(1)}`]);
      if (f.stability && f.stability[2] > 5) cautions.push(["Interval sensitive", `N moves ±${f.stability[2].toFixed(1)}° over 0.5–2× the interval`]);
      if (!f.native) cautions.push(["From the displayed B", "native-cadence FGM was unavailable"]);
      h += `<div class="tk-col">` + (cautions.length
        ? `<div class="tk-caution">${cautions.map(([t, d]) => `<p><b>${t}</b><span>${d}</span></p>`).join("")}</div>`
        : `<p class="tk-good"><i>✓</i>Normal well determined · λ₂/λ₃ = ${f.ratio.toFixed(1)}${sep ? " · L and M separated" : ""}</p>`);
      if (f.stability) h += `<div title="Mean angle from the average direction over seven intervals 0.5–2× this one, same center (Denton et al. 2018, Table 3)"><p class="tk-l2">Stability over 0.5–2× the interval</p><div class="tk-stab">${["L", "M", "N"].map((ax, i) => `<span><em>${ax}</em><b class="mono${ax === "N" && f.stability[i] > 5 ? " gold" : ""}">±${f.stability[i].toFixed(1)}°</b></span>`).join("")}</div></div>`;
      h += `</div><div class="tk-col"><b class="tk-h2">Axes in GSE</b><table class="tk-axes"><tr><th>Axis</th><th>x</th><th>y</th><th>z</th></tr>${[["L", f.l], ["M", f.m], ["N", f.n]].map(([ax, v]) => `<tr><td>${ax}</td>${v.map(x => `<td>${(x >= 0 ? "+" : "−") + Math.abs(x).toFixed(4)}</td>`).join("")}</tr>`).join("")}</table></div>`;
      h += `<div class="tk-col"><button class="tk-btn" data-act="lmn-adjust" title="Open a draft below — the figure keeps this frame until the new one applies">Adjust method or interval…</button>`
        + `<div class="tk-links">${tk.link("lmn-copy", W.lmn.copied ? "✓ Copied" : "Copy axes", "Copy L/M/N in GSE")}${tk.link("lmn-flipL", "⇆ Flip L", "Reverse L (and M), keeping the frame right-handed")}${tk.link("lmn-flipN", "⇅ Flip N", "Reverse N (and M), keeping the frame right-handed")}</div>`
        + tk.link("", "Save frame…", "In the app: keep this frame for this craft, offered again in any window over its interval", true) + `</div>`;
      const cone = f.cones.every(isFinite) ? tk.note(`N error cone: ±${f.cones[0].toFixed(2)}° toward L, ±${f.cones[1].toFixed(2)}° toward M — noise only, not structure (Khrabrov & Sonnerup 1998)`) : "";
      h += tk.dis("lmndiag", "Diagnostics & source", W.open.has("lmndiag"),
        tk.note(`λ₂/λ₃ = ${f.ratio.toFixed(1)} — ${good ? "normal well determined" : "normal poorly determined"} (≥ 10 is the rule of thumb, Sonnerup & Scheible 1998)`)
        + tk.note(`λ₁/λ₂ = ${f.tangent.toFixed(1)} — ${sep ? "L and M separated" : "L and M mix"}`)
        + tk.note(`λ_L ${f.lambda[0].toPrecision(3)}, λ_M ${f.lambda[1].toPrecision(3)}, λ_N ${f.lambda[2].toPrecision(3)} nT²`) + cone
        + tk.note(f.native ? "From native-cadence FGM." : "From the displayed B — native FGM was unavailable.", !f.native)
        + tk.note(`· ${f.samples} B vectors at ${f.cadence}`)
        + tk.note(`Interval ${clock(f.a, true)}–${clock(f.b, true)} UTC (${durText(f.b - f.a)})`)
        + tk.note("Signs follow N_x ≥ 0, L_z ≥ 0 — natural on the dayside, arbitrary in the tail."));
      return h;
    }
    function renderLMN() {
      if (!W.lmn.panel) return;
      if (LX) return LX.render();
      const L = W.lmn, f = L.frame, top = lmnEl.scrollTop;
      let h = `<div class="tk-ph"><b>LMN frame · ${CRAFT[W.n || n0].name}</b>`
        + (f ? `<button class="tk-pill${L.on ? " on" : ""}" data-act="lmn-onoff" title="${L.on ? "The figure is drawn in this LMN frame — click to draw it in GSE, keeping the frame" : "The frame is kept but the figure is in GSE — click to draw it in LMN"}">${L.on ? "LMN ON" : "LMN OFF"}</button>` : "")
        + `<button class="tk-x" data-act="lmn-close" aria-label="Close the LMN frame panel" title="Close the LMN frame panel — an applied frame stays on the figure">×</button></div><div class="tk-pb">`
        + `<div class="tk-row tk-coord"><span class="tk-l2">Figure coordinates</span><b class="mono">${f && L.on ? "LMN" : "GSE"}</b></div>`;
      if (f) {
        h += appliedHTML(f);
        if (L.draft) h += `<p class="tk-note">Draft below · the figure still uses the active frame.</p><div class="tk-card"><div class="tk-row"><b class="tk-h2">Draft</b><span class="tk-sup">· not applied</span>${tk.link("lmn-cancel", "Cancel", "Close the draft; the active frame is unchanged")}</div>${entryHTML()}</div>`;
      } else h += `<div class="tk-col"><p class="tk-title">Create LMN frame</p>${tk.note("No frame applied. Calculate a frame, use a saved one, or enter your axes.")}</div>` + entryHTML();
      lmnEl.innerHTML = h + `</div>`;
      lmnEl.scrollTop = top;
    }
    /** The interval's fields follow its handles without a rebuild of the panel. */
    function lmnTimes() {
      const r = W.lmn.range, s = $('[data-lmn="start"]', lmnEl), e = $('[data-lmn="end"]', lmnEl), d = $(".tk-dur", lmnEl);
      if (!r || !s) return;
      if (document.activeElement !== s) s.value = clock(r[0], true);
      if (document.activeElement !== e) e.value = clock(r[1], true);
      if (d) d.textContent = `${durText(r[1] - r[0])} selected`;
    }
    function applyLMN() {
      const r = W.lmn.range;
      if (!r) return;
      const out = solveMVAB(W.view, r[0], r[1]);
      if (out.error) { W.lmn.error = out.error; renderLMN(); renderSide(); return; }
      Object.assign(W.lmn, { frame: out.frame, on: true, draft: false, error: null, copied: false });
      renderLMN(); renderSide(); redrawCuts(); W.redraw();
    }
    function flip(lAxis) {
      const f = W.lmn.frame, neg = (v) => v.map(x => -x);
      W.lmn.frame = Object.assign({}, f, lAxis ? { l: neg(f.l), m: neg(f.m) } : { n: neg(f.n), m: neg(f.m) });
      renderLMN(); redrawCuts(); W.redraw();
    }

    // ── the tools' actions ──
    function act(name, b) {
      const L = W.lmn;
      switch (name) {
        case "toggle": { const k = b.dataset.key; if (W.open.has(k)) W.open.delete(k); else W.open.add(k); renderSide(); renderLMN(); return; }
        case "paint": W.paint = W.paint === b.dataset.kind ? null : b.dataset.kind; renderSide(); W.redraw(); return;
        case "band-x": W.bands.splice(+b.dataset.i, 1); renderSide(); renderLMN(); W.redraw(); return;
        case "bands-clear": W.bands = []; W.paint = null; renderSide(); renderLMN(); W.redraw(); return;
        case "lmn-close": L.panel = false; L.draft = false; renderSide(); relayout(); return;
        case "lmn-onoff": L.on = !L.on; renderLMN(); renderSide(); redrawCuts(); W.redraw(); return;
        case "lmn-apply": applyLMN(); return;
        case "crescent": W.crescent(); return;
        case "lmn-place": defaultInterval(); renderLMN(); W.redraw(); return;
        case "lmn-painted": { const mp = W.bands.find(x => x.kind === "mpBL"); if (mp) { L.range = [mp.a, mp.b]; renderLMN(); W.redraw(); } return; }
        case "lmn-adjust": L.draft = true; L.range = [L.frame.a, L.frame.b]; renderLMN(); W.redraw(); return;
        case "lmn-cancel": L.draft = false; L.error = null; renderLMN(); W.redraw(); return;
        case "lmn-flipL": flip(true); return;
        case "lmn-flipN": flip(false); return;
        case "lmn-copy": {
          const f = L.frame, txt = [["L", f.l], ["M", f.m], ["N", f.n]].map(([k, v]) => `${k} ${v.map(x => x.toFixed(4)).join(" ")}`).join("\n");
          if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
          L.copied = true; renderLMN();
          setTimeout(() => { L.copied = false; renderLMN(); }, 1500);
          return;
        }
      }
    }
    function onTools(e) {
      const b = e.target.closest("[data-tab], [data-act]");
      if (!b || b.disabled) return;
      if (b.dataset.tab) { W.tab = b.dataset.tab; renderSide(); return; }
      if (b.dataset.act) act(b.dataset.act, b);
    }
    side.addEventListener("click", onTools);
    lmnEl.addEventListener("click", onTools);
    function onChange(e) {
      const x = e.target, d = x.dataset, M = MISSIONS[C.mission];
      if (d.fig) {
        if (d.fig === "preset") { if (x.value !== "custom") { const keys = M.presets[+x.value][1]; C.stack = keys.filter(avail); if (W.dropped) W.dropped = new Set(keys.filter(k => !avail(k))); } }
        else if (d.fig === "smoothW") C.smoothW = +x.value;
        else C[d.fig] = x.checked;
      } else if (d.kind) {                                 // a subplot back at its canonical place, or off
        const k = d.kind, rank = (q) => { const i = CANON.indexOf(q); return i < 0 ? 99 : i; };
        if (!x.checked) C.stack = C.stack.filter(q => q !== k);
        else if (!C.stack.includes(k)) { const i = C.stack.findIndex(q => rank(q) > rank(k)); C.stack.splice(i < 0 ? C.stack.length : i, 0, k); }
      } else if (d.an === "lmn") {
        W.lmn.panel = x.checked;
        if (x.checked && !W.lmn.range && !W.lmn.frame) defaultInterval();
        if (!x.checked) W.lmn.draft = false;
        renderLMN(); relayout();
      } else if (d.an === "vdf") { W.setVDF(x.checked); return; }
      else if (d.vdf) {
        const V = W.vdf;
        const p = d.vdf === "preset" && VDF_PRESETS.find(q => q.id === x.value);
        if (p) { Object.assign(V, p.v); V.preset = p.id; }
        else if (d.vdf === "preset") return;
        else if (d.vdf === "colors") [V.zlo, V.zhi] = x.value.split(",").map(Number);
        else if (d.vdf === "frame") V.frame = x.value;
        else if (d.vdf === "subtract") V.subtract = x.value === "1";
        else V[d.vdf] = +x.value;
        redrawCuts();
      } else if (d.lmn === "mark") W.lmn.mark = x.checked;
      else if (d.lmn === "start" || d.lmn === "end") {
        const t = parseClock(x.value), r = W.lmn.range;
        if (t === null || !r) { lmnTimes(); return; }
        W.lmn.range = d.lmn === "start" ? [Math.min(t, r[1] - 0.01), r[1]] : [r[0], Math.max(t, r[0] + 0.01)];
        renderLMN();
      }
      renderSide(); renderLMN(); W.redraw();
    }
    side.addEventListener("change", onChange);
    lmnEl.addEventListener("change", onChange);
    side.addEventListener("input", (e) => { if (e.target.dataset.vdf === "sigma") { const u = e.target.nextElementSibling; if (u) u.textContent = +e.target.value > 0 ? `σ ${(+e.target.value).toFixed(1)}` : "off"; } });
    lmnEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches(".tk-time")) e.target.blur(); });

    // ── the VDF cuts: + Add in the bar, a column per cut (VDFSidePanel) ──
    W.setVDF = async (on) => {
      W.vdf.on = on;
      renderSide(); relayout();
      if (on) await loadCuts(); else renderCuts();
    };
    async function loadCuts() {
      const V = W.vdf;
      V.data = null;
      if (V.on && LIVE && CRAFT[W.n].mission === "mms") V.data = { e: SRC.vdf(W.n, "des"), i: SRC.vdf(W.n, "dis") };
      else if (V.on && (W.n === 2 || W.n === 3)) { const e = await loadVDF(W.n).catch(() => null); V.data = e ? { e } : null; }
      renderCuts();
    }
    /** Where + Add puts a cut (effectiveVdfTime): the last cut's time, else the window's moment while it is on screen,
     *  else the middle of what is. */
    function addTime() {
      const last = W.vdf.cuts[W.vdf.cuts.length - 1], m = host.moment();
      return last ? last.t : m >= A.a && m <= A.b ? m : (A.a + A.b) / 2;
    }
    /** The crescent, set up in one go: MMS2 if the window shows a probe without distributions here, the crescent preset,
     *  cut 1 at the crescent (added if there is none) and the figure ±5 s around it. */
    W.crescent = async () => {
      if (W.n !== 2 && W.n !== 3) await W.setCraft(2);
      if (W.n !== 2 && W.n !== 3) return;
      Object.assign(W.vdf, VDF_PRESETS[1].v, { preset: "burch" });
      if (!W.vdf.on) await W.setVDF(true);
      else if (!W.vdf.data) await loadCuts();
      const t = CRESCENT_T[W.n];
      if (W.vdf.cuts.length) { W.vdf.cuts[0].t = t; renderCuts(); } else W.addCut(t);
      renderSide();
      A.setFocus(t + 0.015 - 5, t + 0.015 + 5);
    };
    W.addCut = (t, sp = "e") => {
      const V = W.vdf, c = { id: ++V.id, t, sp, color: CUT_COLORS[V.cuts.length % CUT_COLORS.length] };
      V.cuts.push(c);
      renderCuts(); relayout();
      return c;
    };
    function moveCut(c, t) {
      if (!c || Math.abs(c.t - t) < 1e-6) return;
      c.t = t;
      drawCut(c); W.redraw();
    }
    function addMenu() {
      const t = addTime(), last = W.vdf.cuts[W.vdf.cuts.length - 1], off = 'disabled title="In the app"';
      return `<p class="pm-h">Add a cut at ${clock(t, true)}</p><button role="menuitem" ${LIVE ? 'data-add="i"' : off}>Ions</button><button role="menuitem" data-add="e">Electrons</button>`
        + [["H", "H⁺"], ["Hepp", "He⁺⁺"], ["He", "He⁺"], ["O", "O⁺"]].map(([k, s]) => `<button role="menuitem" ${!LIVE ? off : k === "Hepp" ? 'disabled title="Helios cuts H⁺, He⁺ and O⁺"' : `data-add="${k}"`}>HPCA ${s}</button>`).join("")
        + `<p class="pm-h">Four-spacecraft ∇fₑ — Vlasov terms (Shuster et al.)</p><button role="menuitem" ${off}>The ∇fₑ terms · in the app</button>`
        + (last ? `<hr><button role="menuitem" data-add="next">Another fₑ electrons cut, 1 s later</button>` : "")
        + (HAS_CRESCENT ? `<hr><button role="menuitem" data-add="crescent" title="${esc(CRESCENT_HELP)}">The Burch et al. 2016 crescent, ${clock(CRESCENT_T[W.n] ?? CRESCENT_T[2], true)}</button>` : "")
        + (W.vdf.cuts.length ? `<hr><button role="menuitem" class="pm-danger" data-add="clear">Remove all cuts</button>` : "");
    }
    if (HAS_CRESCENT) $(".fc-cres", el).addEventListener("click", () => W.crescent());
    $(".fc-menu", el).addEventListener("click", (e) => {
      const b = e.target.closest("[data-add]");
      if (!b) return;
      shut();
      const V = W.vdf, k = b.dataset.add;
      if (k === "e" || k === "i" || HPCA_RECIPE[k]) W.addCut(addTime(), k);
      else if (k === "next") W.addCut(V.cuts[V.cuts.length - 1].t + 1);
      else if (k === "crescent") W.crescent();
      else if (k === "clear") { V.cuts = []; renderCuts(); relayout(); }
    });
    const vdfOpts = () => {
      const V = W.vdf, L = W.lmn, f = L.frame;
      let gsm = null;
      if (V.frame === "gsm" && host.S) {                    // GSE → GSM from the dipole axis at the event (MEC's SM frame)
        const tc = D.m.event.crossing, F = host.S.frames, i = F.t.reduce((b, t, k) => (Math.abs(t - tc) < Math.abs(F.t[b] - tc) ? k : b), 0), m = F.sm[i];
        const y = unit3(cross3([m[2], m[5], m[8]], [1, 0, 0]));
        gsm = [[1, 0, 0], y, cross3([1, 0, 0], y)];
      }
      return { frame: V.frame, lmn: f && L.on ? [f.l, f.m, f.n] : null, gsm, records: V.records, subtract: V.subtract, vmax: V.vmax, sigma: V.sigma };
    };
    const SPN = (c) => (HPCA_RECIPE[c.sp] ? `f ${HPCA_RECIPE[c.sp].name} · HPCA` : c.sp === "i" ? "fᵢ ions" : "fₑ electrons");
    function renderCuts() {
      const V = W.vdf;
      $(".vd-empty", el).hidden = V.cuts.length > 0;
      $(".fc-chips", el).innerHTML = V.cuts.map((c, i) => `<span class="fc-chip" title="${SPN(c)} at ${clock(c.t, true)} — edit in its column, drag its line, or × there to remove"><i style="background:${c.color}">${i + 1}</i>${HPCA_RECIPE[c.sp] ? HPCA_RECIPE[c.sp].name : c.sp === "i" ? "i⁺" : "e⁻"}</span>`).join("");
      cols.innerHTML = V.cuts.map((c, i) => `<div class="vd-col" data-id="${c.id}">
          <div class="vd-head"><span class="vd-n" style="background:${c.color}" title="Cut ${i + 1}: its line on the figure is this color">${i + 1}</span><b class="vd-title">${SPN(c)}</b>
            <input class="vd-time" value="${clock(c.t, true)}" spellcheck="false" aria-label="Cut ${i + 1}'s time" title="This cut's time — click, type HH:mm:ss.fff and press Return" style="--c:${c.color}">
            <button class="vd-step" data-step="-1" aria-label="One record earlier" title="One record earlier">‹</button><button class="vd-step" data-step="1" aria-label="One record later" title="One record later">›</button><button class="vd-x" aria-label="Remove this cut" title="Remove this cut">×</button></div>
          <p class="vd-rec">—</p><p class="vd-note"></p><canvas class="vd-cv" aria-label="Cut ${i + 1}: three plane cuts of the electron distribution"></canvas><p class="vd-msg" hidden></p></div>`).join("");
      V.cuts.forEach(drawCut);
      W.redraw();
    }
    function redrawCuts() { if (W.vdf.on) W.vdf.cuts.forEach(drawCut); }
    function drawCut(c) {
      const box = $(`.vd-col[data-id="${c.id}"]`, cols);
      if (!box) return;
      if (HPCA_RECIPE[c.sp]) return drawHPCACut(c, box);
      const V = W.vdf.data && W.vdf.data[c.sp || "e"], cv = $(".vd-cv", box), msg = $(".vd-msg", box), timeIn = $(".vd-time", box), ion = c.sp === "i";
      if (document.activeElement !== timeIn) timeIn.value = clock(c.t, true);
      const o = vdfOpts(), out = V ? cutFPI(V, c.t, ion ? Object.assign({}, o, { vmax: W.vdf.vmaxI || 1500, sigma: 0 }) : o) : null;
      cv.hidden = !out; msg.hidden = !!out;
      $(".vd-title", box).textContent = out ? `${SPN(c)} · ${out.tag}` : SPN(c);
      $(".vd-rec", box).textContent = out ? `record ${new Date(T0 + out.start * 1000).toISOString().slice(0, 10)}  ${clock(out.start, true)}–${clock(out.end, true).slice(6)} UT` : "—";
      $(".vd-note", box).textContent = out ? out.note : "";
      if (!out && LIVE && V) {                              // live: fetch the distributions around the cut, then draw
        if (!V.covers(c.t)) {
          msg.textContent = `fetching ${ion ? "ion" : "electron"} distributions from CDAWeb…`;
          V.ensure(c.t).then(() => drawCut(c), () => { msg.textContent = "The distributions could not be fetched."; });
        } else msg.textContent = `No FPI-${ion ? "DIS" : "DES"} burst distribution at this time.` + " Burst data come in segments: drag the cut's line into one (the green bar above the figure), or type a time in it.";
        return;
      }
      if (!out) {
        msg.textContent = W.n !== 2 && W.n !== 3
          ? "This demo carries FPI-DES burst distributions for MMS2 and MMS3, 13:07:01.0–03.5 UT: pick one from this window's menu. Helios loads any burst interval, for any probe."
          : V ? "No burst distribution here in this demo: its FPI-DES distributions run 13:07:01.0–03.5 UT. Type a time in that span, or drag the cut's line." : "loading electron distribution…";
        return;
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = 250, h = 3 * 216;
      cv.width = w * dpr; cv.height = h * dpr; cv.style.width = `${w}px`; cv.style.height = `${h}px`;
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
      let zlo = W.vdf.zlo, zhi = W.vdf.zhi;
      if (ion) { zlo = out.zLo ?? -27; zhi = out.zHi ?? -20; }
      out.slices.forEach((s, k) => drawSlice(ctx, 0, k * 216, w, 216, s, zlo, zhi, W.vdf.contours));
    }
    /** An HPCA cut: the survey half-spin nearest the cut's time, fetched once per time, cut with the species' recipe. */
    function drawHPCACut(c, box) {
      const cv = $(".vd-cv", box), msg = $(".vd-msg", box), timeIn = $(".vd-time", box), R = HPCA_RECIPE[c.sp];
      if (document.activeElement !== timeIn) timeIn.value = clock(c.t, true);
      $(".vd-title", box).textContent = SPN(c);
      const show = (text) => { cv.hidden = true; msg.hidden = false; msg.textContent = text; $(".vd-rec", box).textContent = "—"; $(".vd-note", box).textContent = ""; };
      if (!LIVE || CRAFT[W.n].mission !== "mms") return show("HPCA distributions are fetched live for MMS.");
      // the same half-spin (pyspedas picks the one whose center, sector 0 + 9.375 s, is nearest) needs no new request
      const same = c.hp && c.hp.n === W.n && c.hp.A && !c.hp.A.error && Math.abs(c.t - (c.hp.A.t0 + 9.375)) <= 5;
      if (same) c.hp.t = c.t;
      if (!c.hp || c.hp.t !== c.t || c.hp.n !== W.n) {
        const want = { t: c.t, n: W.n, A: null };
        c.hp = want;
        show(`fetching the HPCA ${R.name} survey half-spin from CDAWeb…`);
        clearTimeout(c.hpTimer);                             // a dragged line asks once it settles
        c.hpTimer = setTimeout(() => SRC.hpcaDist(W.n, c.sp, c.t).then((A) => { if (c.hp === want) { want.A = A; drawCut(c); } }), 300);
        return;
      }
      if (!c.hp.A) return show(`fetching the HPCA ${R.name} survey half-spin from CDAWeb…`);
      if (c.hp.A.error) return show(c.hp.A.error);
      const o = vdfOpts(), key = JSON.stringify([o.frame, o.subtract, o.lmn, o.gsm]);
      if (c.hp.key !== key) { c.hp.out = cutHPCA(c.hp.A, o); c.hp.key = key; }
      const out = c.hp.out;
      cv.hidden = false; msg.hidden = true;
      $(".vd-title", box).textContent = `${SPN(c)} · ${out.tag}`;
      $(".vd-rec", box).textContent = `half-spin ${new Date(T0 + out.start * 1000).toISOString().slice(0, 10)}  ${clock(out.start)}–${clock(out.end).slice(3)} UT`;
      $(".vd-note", box).textContent = out.note;
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = 250, h = 3 * 216;
      cv.width = w * dpr; cv.height = h * dpr; cv.style.width = `${w}px`; cv.style.height = `${h}px`;
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
      out.slices.forEach((sl, k) => drawSlice(ctx, 0, k * 216, w, 216, sl, out.zLo, out.zHi, 8));
    }
    cols.addEventListener("click", (e) => {
      const b = e.target.closest(".vd-step, .vd-x"), col = e.target.closest(".vd-col");
      if (!b || !col) return;
      const c = W.vdf.cuts.find(x => x.id === +col.dataset.id);
      if (!c) return;
      if (b.classList.contains("vd-x")) { W.vdf.cuts.splice(W.vdf.cuts.indexOf(c), 1); renderCuts(); relayout(); return; }
      moveCut(c, c.t + (HPCA_RECIPE[c.sp] ? 10 : c.sp === "i" ? 0.15 : 0.03) * +b.dataset.step);
    });
    cols.addEventListener("change", (e) => {
      if (!e.target.matches(".vd-time")) return;
      const c = W.vdf.cuts.find(x => x.id === +e.target.closest(".vd-col").dataset.id), t = parseClock(e.target.value);
      if (!c) return;
      if (t === null) { e.target.value = clock(c.t, true); return; }
      moveCut(c, t);
    });
    cols.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches(".vd-time")) e.target.blur(); if (e.key === "Escape" && e.target.matches(".vd-time")) e.target.blur(); });

    // ── the bar: the craft and range menus, + Add, the tools button ──
    const menus = $$(".pick-menu", el);
    function shut() { menus.forEach(m => { m.hidden = true; m.previousElementSibling.setAttribute("aria-expanded", "false"); }); }
    for (const m of menus) {
      const btn = m.previousElementSibling;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const was = m.hidden;
        shut();
        if (was && m.classList.contains("fc-menu")) m.innerHTML = addMenu();
        m.hidden = !was; btn.setAttribute("aria-expanded", String(was));
      });
    }
    document.addEventListener("click", (e) => { if (!el.contains(e.target) || !e.target.closest(".pick-menu, .pick")) shut(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") shut(); });
    $(".fw-pick .pick-menu", el).addEventListener("click", (e) => {
      const o = e.target.closest("[data-n]");
      if (!o) return;
      shut();
      W.setCraft(isNaN(+o.dataset.n) ? o.dataset.n : +o.dataset.n);
    });
    $(".fw-range .pick-menu", el).addEventListener("click", (e) => {
      const o = e.target.closest("[data-m]");
      if (!o) return;
      shut();
      host.setRange(W, +o.dataset.m);
      W.rangeText();
    });
    $(".fw-reset", el).addEventListener("click", () => { if (A.home) { A.setFocus(...A.home); W.rangeText(); } });

    // ── Save the figure as a PNG (Helios's saveFigure): the figure as it is drawn, on white with the craft's name over it,
    //    1000 points wide and as tall as its subplots need, its type 1.5× the screen's, at two pixels a point; the VDF
    //    cuts' columns beside it while they are open. Named as Helios names it: "MMS1 2015-10-16 1237-1337 UT.png". ──
    /** What did not come of the data in the window's range, for its saved files. */
    const notCome = () => { const d = D.craft[W.n]; return LIVE && SRC.short ? [d && d.again && d.banner, SRC.short(W.n, T0 + A.a * 1000, T0 + A.b * 1000)].filter(Boolean).join(" ") : ""; };
    function figureCanvas() {
      W.drawNow();                                         // the figure's settings as they are now
      const n = Math.max(W.panel.rows, 3), TYPE = 1.5, w = Math.round(1000 / TYPE), h = Math.round(clamp(130 + 110 * n, 460, 1600) / TYPE);
      const box = document.createElement("div"), c1 = document.createElement("canvas"), c2 = document.createElement("canvas");
      box.style.cssText = `position:fixed;left:-20000px;top:0;width:${w}px;height:${h}px;visibility:hidden;pointer-events:none`;
      for (const c of [c1, c2]) { c.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%"; c.pxScale = 2 * TYPE; box.appendChild(c); }
      el.appendChild(box);                                 // (in the window: a window in its own tab is all of the page that is laid out)
      try {
        const still = Object.assign(Object.create(A), { hover: null, hoverY: null, sel: null, setHover() {}, setFocus() {} });
        Panel(W.view, still, c1, c2, Object.assign({}, C, { still: true, tracker: false, title: W.panel.versions ? window.Omni.title(W.panel.versions) : CRAFT[W.n].name, fs: TYPE })).draw();
        // the open cuts' columns: 250 points each, as on screen
        const open = W.vdf.on ? [...cols.querySelectorAll(".vd-col")].filter(b => { const cv = $(".vd-cv", b); return cv && !cv.hidden && cv.width > 0; }) : [];
        const CW = 500, HEAD = 96, colH = Math.max(0, ...open.map(b => { const cv = $(".vd-cv", b); return HEAD + Math.round(CW * cv.height / cv.width) + 16; }));
        const out = document.createElement("canvas"), high = Math.max(c1.height, colH);
        out.width = c1.width + CW * open.length; out.height = high;
        const x = out.getContext("2d");
        // under the figure, what did not come (a stretch without data looks like a gap in them) and ESA's warnings for what is drawn, in short
        const warn = shorten(warnText(W.panel.warnings(), isoMs((A.a + A.b) / 2).slice(0, 10)), 480), lines = [], SAY = { size: 22, color: "rgba(0,0,0,0.72)" };
        const fits = (str) => rich(x, str, 0, 0, { ...SAY, measure: true }) <= out.width - 60;
        for (const w1 of [notCome(), warn].join(" ").split(" ").filter(Boolean)) {
          const last = lines[lines.length - 1];
          if (last !== undefined && fits(`${last} ${w1}`)) { lines[lines.length - 1] = `${last} ${w1}`; continue; }
          lines.push("");
          for (const ch of w1) { if (!fits(lines[lines.length - 1] + ch)) lines.push(""); lines[lines.length - 1] += ch; }   // (a word longer than the line goes on in the next)
        }
        if (lines.length) out.height = high + 24 + 32 * lines.length;
        x.fillStyle = "#fff"; x.fillRect(0, 0, out.width, out.height);
        lines.forEach((l, i) => rich(x, l, 30, high + 20 + 32 * i, SAY));
        x.drawImage(c1, 0, 0); x.drawImage(c2, 0, 0);
        x.imageSmoothingQuality = "high";
        open.forEach((b, i) => {
          const x0 = c1.width + CW * i, cv = $(".vd-cv", b), chip = $(".vd-n", b), mid = x0 + CW / 2;
          x.fillStyle = chip.style.background || "#1f70d9"; x.beginPath(); x.arc(x0 + 30, 30, 16, 0, Math.PI * 2); x.fill();
          rich(x, chip.textContent, x0 + 30, 31, { size: 20, weight: 700, align: "center", color: "#fff" });
          rich(x, $(".vd-title", b).textContent, x0 + 56, 31, { size: 21, weight: 700, color: "#000" });
          rich(x, `${$(".vd-time", b).value} UT`, x0 + CW - 14, 31, { size: 19, weight: 600, align: "right", color: chip.style.background || "#000" });
          rich(x, $(".vd-rec", b).textContent, mid, 62, { size: 15, align: "center", color: "rgba(0,0,0,0.62)" });
          rich(x, $(".vd-note", b).textContent, mid, 82, { size: 15, align: "center", color: "rgba(0,0,0,0.62)" });
          x.drawImage(cv, x0, HEAD, CW, Math.round(CW * cv.height / cv.width));
          x.fillStyle = "rgba(0,0,0,0.1)"; x.fillRect(x0, 0, 2, high);   // the column's edge, down the whole picture
        });
        return out;
      } finally { box.remove(); }
    }
    const saveBtn = $(".fw-save", el);
    let saveTimer = null;
    saveBtn.addEventListener("click", () => {
      if (!W.n || !W.panel.rows) return;
      const hm = (t) => clock(t).slice(0, 5).replace(":", ""), day = new Date(T0 + A.a * 1000).toISOString().slice(0, 10);
      const name = `${CRAFT[W.n].name} ${day} ${hm(A.a)}-${hm(A.b)} UT.png`;
      let out;
      try { out = figureCanvas(); } catch (err) { console.error(err); saveBtn.title = "The figure could not be saved."; return; }
      out.toBlob((blob) => {
        if (!blob) { saveBtn.title = "The figure could not be saved."; return; }
        const url = URL.createObjectURL(blob), link = Object.assign(document.createElement("a"), { href: url, download: name });
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        saveBtn.innerHTML = SAVED; saveBtn.classList.add("done");   // Helios's green tick, for a moment
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { saveBtn.innerHTML = SAVE; saveBtn.classList.remove("done"); }, 1600);
      }, "image/png");
    });
    // ── Save Data as CSV (Helios's PlottedCSV.panelFiles): every subplot as drawn, after the window's corrections and at
    //    the tier drawn, one CSV per subplot and time base with a single header row, time_utc first; a spectrogram one
    //    row per record and one column per energy bin. A README names each file. The Mac app writes the files into a new
    //    folder in Downloads; a browser cannot, so the same folder comes as a zip, named as Helios names the folder. ──
    function dataFiles() {
      W.drawNow();
      const none = (D.craft[W.n] || {}).bare || {};          // (the figure leaves their rows out where it has others)
      const T = W.panel.table([...new Set([...W.dropped || [], ...C.stack || []])].filter(q => KINDS[q] && none[Object.assign({}, kindOf(C.mission, q), W.view.relabel && W.view.relabel[q]).spec]));
      if (!T) return null;
      const name = CRAFT[W.n].name, mms = C.mission === "mms";
      const fixes = [];
      if (mms && C.spintone) fixes.push("spin-tone correction");
      if (C.smooth) fixes.push(`boxcar smoothing (width ${C.smoothW})`);
      if (C.outliers) fixes.push("outlier rejection");
      if (C.lmn) fixes.push(`LMN rotation${C.lmn.label ? ` (${C.lmn.label})` : ""}`);
      let readme = `${name} — the data of the window as drawn, ${isoMs(T.a)} – ${isoMs(T.b)} UTC.\n`;
      readme += `Saved by Helios Live ${new Date().toISOString()} UTC. Times are UTC (ISO 8601, ms). Missing values are nan. A value of 0 is a measurement.\n`;
      readme += `Window corrections: ${fixes.length ? fixes.join(", ") : "none"}.\n`;
      readme += "Numbers are written with up to 7 significant digits. "
        + (T.rows.some(r => r.lines) ? "The lines keep the digits the archive sent. " : "")
        + (T.rows.some(r => r.spec) ? "Spectrogram values are right to about one part in a million. " : "")
        + (mms ? "MMS data come from CDAWeb's CDF files at full precision, or from its HAPI text service where a CDF subset was slow (FPI moments and spectra there: 3 significant digits; FGM: 6).\n"
               : "CDAWeb's HAPI text service can send fewer digits than its CDF files hold.\n");
      if (W.panel.versions) readme += `${D.craft[W.n].note(W.panel.versions)} Each value's version is in the column beside it.\n`;
      let placed = false;
      for (const [sets, title, name, whose, what] of [[["esp"], /^PEACE/, "PEACE", "ESA's", "spin"], [["isp", "dis"], /^Ions$/, "Ion", "the archive's", "spin"],
                                                       [["esp", "des"], /^Electrons$/, "Electron", "the archive's", "spin"], [["swea"], /^SWEA/, "SWEA", "the archive's", "sweep"],
                                                       [["lepE"], /^LEP e/, "LEP electron", "the archive's", "record"], [["lepI"], /^LEP ions$/, "LEP ion", "the archive's", "record"],
                                                       [["epi"], /^EPIC ions$/, "EPIC ion", "the archive's", "record"]]) {
        const S = sets.map(ds => W.view?.sv?.[ds]).find(S => S && S.mid);
        if (!S || !T.rows.some(r => title.test(r.title) && r.spec && r.spec.length)) continue;
        placed = true;
        const long = Array.from(S.end, (t, i) => t - S.begin[i]).sort((p, q) => p - q);
        readme += `${name} spectrogram: each time is ${whose} and marks the ${S.starts ? "start" : "middle"} of a ${what} of ${long[long.length >> 1].toFixed(1)} s.${S.starts ? " The GMOM file says that it marks the center." : ""}\n${S.energies ? `${S.energies}\n` : ""}`;
      }
      if (placed) readme += "Each of these samples is drawn until the next one begins. Before a gap it ends with its own record, and so does the last of the loaded samples. Where only one record of many is sent, these two are as long as the spacing before them.\n";
      if (T.fpi) readme += "FPI's times mark the start of each record (CMAD §4.3.1.1), and these files keep them. A record lasts 4.5 s in fast survey. In burst it lasts 150 ms for ions and 30 ms for electrons. V⊥ and −V×B are at the middle of each record.\n";
      if (T.moved.length) readme += `These records were moved from the archive's time tag, their start, to their middle: ${T.moved.map(([id, s]) => `${id} by ${s} s`).join(", ")}.\n`;
      for (const s of T.says) readme += `${s}\n`;
      const gone = notCome(), note = (D.craft[W.n] || {}).banner;
      if (note && !gone.includes(note)) readme += `The window's note: ${note}\n`;
      if (gone) readme += `${gone}\n`;
      if (T.tier === "reduced") readme += "At this time range the window draws B box-averaged to 0.15 s and the burst electron moments averaged onto the ion records, as Helios does; the files hold those averages.\n";
      if (T.tier === "survey") readme += "At this time range the window draws survey data only, with B box-averaged to 4.5 s, as Helios does; the files hold those averages.\n";
      if (T.rows.some(r => r.fpiJ)) readme += J_NOTES.join(" ") + "\n";
      const gaps = gapLine(W.panel.momentless());
      if (gaps) readme += gaps + "\n";
      for (const w of W.panel.warnings())                   // ESA's own words, whole, and where they come from
        readme += w.unread ? `PEACE: ${unreadWords(w)}: ${w.file}.\n`
          : `PEACE: ESA's warning for these data, ${isoMs(w.from)} – ${isoMs(w.to)} UTC: ${w.text}${/[.!?]$/.test(w.text) ? "" : "."} Source: ${w.file}, sent with the data by ESA's Cluster Science Archive.\n`;
      readme += "\n";
      const files = [], left = [], held = [], bare = [], lacks = new Set();   // bare: spectrograms of which no sample in the range has energies; lacks: why
      const unseen = (row) => (row.unseen ? ` Not drawn: none of its own values is above 0${row.spec ? ", and the color scale is logarithmic" : row.linear ? "" : ", and the axis is logarithmic"}.` : "");
      const safe = (x) => x.replace(/[\/:\\?%*|"<>\n]/g, "-").split(/\s+/).filter(Boolean).join(" ");
      T.rows.forEach((row, k) => {
        const base = `${pad2(k + 1)} ${safe(row.title)}`;
        if (row.missing) { left.push(row.title); return; }
        if (row.held && !row.spec) { held.push(row.title); return; }
        if (row.spec) {
          for (const [k, reason] of [[1, "The energies are not known."], [2, "The page has no energies for this number of channels."], [3, "A channel is missing."]]) {
            const n = row.undrawn ? row.undrawn[k] : 0;
            if (n) readme += `${row.title}: ${n} ${n > 1 ? "samples" : "sample"} of the archive in this range ${n > 1 ? "are" : "is"} not drawn and not saved. ${row.waits && k < 3 ? "The L2 file's energies were still loading." : reason}\n`;
          }
          for (const [k, reason] of [["waits", "The L2 file's energies were still loading."], ["lost", "CDAWeb did not send the L2 file's energies."], ["none", "CDAWeb has no L2 energies for this window."], ["came", "The L2 file does not give them."]]) {
            const n = row.table ? row.table[k] : 0;
            if (n) readme += `${row.title}: the energies of ${n} ${n > 1 ? "samples are" : "sample are"} from a table in the page. ${reason}\n`;
          }
          if (!row.spec.length) {
            const of = row.undrawn ? [1, 2].filter(k => row.undrawn[k]) : [];
            for (const k of of) lacks.add(row.waits ? 0 : k);
            (of.length && !row.waits ? bare : left).push(row.title); return;
          }
          const axis = /Hz$/.test(row.axisUnit || "") ? `frequency bin centers (${row.axisUnit})` : `energy bin centers${row.axisUnit ? ` (${row.axisUnit})` : ""}`;
          const tags = row.spec.flatMap(g => g.t), again = tags.length - new Set(tags).size;   // (each is saved, and drawn beside the other)
          row.spec.forEach((g, j) => {
            const stem = base + (row.spec.length > 1 ? ` (${j + 1})` : ""), fname = `${stem}.csv`;
            const sheet = (name, cells) => files.push({ name, text: ["time_utc," + g.energies.map(g7).join(","), ...g.t.map((t, i) => isoMs(t) + "," + cells[i].map(g7).join(","))].join("\n") + "\n" });
            sheet(fname, g.rows);
            readme += `${fname} — ${row.title} spectrogram, ${row.unit}; columns are ${axis}${row.spec.length > 1 ? `, energy table ${j + 1} of ${row.spec.length}` : ""}, ${g.t.length} rows.`
              + (!g.sweep ? "" : g.sweep === "own" ? " The energies are each sample's own, from the L2 file." : g.unsure ? ` It is not known whether ${g.unsure === g.t.length ? "these" : `${g.unsure} of these`} samples were measured with ESA's low-energy sweep. The energies are those of the magnetosphere's sweep, from a table in the page.`
                : ` These samples were measured with ESA's ${g.sweep} sweep. Its energies are from a table in the page.`) + (row.coded ? " Values are read back from the page's 8-bit store (1/254 of the color range)." : "") + (row.about && !j ? ` ${row.about}` : "")
              + (row.bins && !j ? ` In ${row.bins[1].toLocaleString("en-US")} of ${row.bins[0].toLocaleString("en-US")} values some pitch-angle bins have no data.` : "")
              + (row.filled && !j ? " A channel that is empty in a single sample is drawn with the value of the sample before it. The file has nan there." : "")
              + unseen(row) + (row.held && !j ? " A sample whose time lies outside the range is drawn too, and is not saved." : "")
              + (again && !j ? ` ${again === 1 ? "1 record has" : `${again} records have`} the time of another one, as the archive sent them.` : "") + "\n";
            if (!g.share) return;
            // PEACE: how much of the pitch angles each value has, in a table of the same shape beside it, so that every value can be told apart
            const beside = `${stem} pitch-angle coverage.csv`;
            sheet(beside, g.share);
            readme += `${beside} — for each value of ${fname}, the share of the ${g.pitches ? `${g.pitches} ` : ""}pitch-angle bins that have data. The rows and columns are the same. 1 means all of the bins. 0 means none, and the value is nan.\n`;
          });
          return;
        }
        // lines that share a time base (every stamp the same) become one table, a column each
        const groups = [];
        for (const l of row.lines) {
          const g = groups.find(g => g[0].t.length === l.t.length && l.t.every((x, i) => x === g[0].t[i]));
          if (g) g.push(l); else groups.push([l]);
        }
        const kept = groups.filter(g => g[0].t.length);
        if (!kept.length) { left.push(row.title); return; }
        kept.forEach((g, j) => {
          const fname = base + (kept.length > 1 ? ` (${j + 1})` : "") + ".csv";
          const out = ["time_utc," + g.map(l => csvField(l.name + (l.unit ? ` [${l.unit}]` : "")) + (l.from ? ",OMNI version" : "")).join(",")];
          const t = g[0].t;
          for (let i = 0; i < t.length; i++) { let line = isoMs(t[i]); for (const l of g) line += "," + g7(l.v[i]) + (l.from ? "," + l.from[i] : ""); out.push(line); }
          files.push({ name: fname, text: out.join("\n") + "\n" });
          const src = [...new Set(g.flatMap(l => l.src))];
          readme += `${fname} — ${row.title}: ${g.map(l => l.name).join(", ")}${row.unit ? ` (${row.unit})` : ""}, ${t.length} rows.${src.length ? ` From ${src.join("; ")}.` : ""}${unseen(row)}\n`;
        });
      });
      for (const q of W.awaited()) { const x = plainText(Object.assign({}, kindOf(C.mission, q), W.view.relabel && W.view.relabel[q]).label); if (!left.includes(x) && !bare.includes(x)) left.push(x); }
      if (left.length) readme += `\nNot saved, with no data in the range or still loading: ${left.join(", ")}.\n`;
      if (bare.length) readme += `\nNot saved, as the energies of the samples are not known: ${bare.join(", ")}.\n`;
      if (held.length) readme += `\nNot saved, as the times of the samples lie outside the range: ${held.join(", ")}.\n`;
      readme += "\nNot saved: painted regions, VDF cuts and pins.\n";
      readme += "\nPython: pandas.read_csv(path, parse_dates=[\"time_utc\"]) reads each file.\n";
      files.unshift({ name: "README.txt", text: readme });
      const hm = (t) => clock(t).slice(0, 5).replace(":", ""), day = new Date(T0 + T.a * 1000).toISOString().slice(0, 10);
      return { folder: `${name} ${day} ${hm(T.a)}-${hm(T.b)} UT data`, files, held: held.length > 0,
        lacks: !lacks.size ? "" : lacks.has(0) ? "Nothing to save yet: the energies of the samples in this range are still loading." : lacks.has(1) ? "Nothing to save: the energies of the samples in this range are not known." : "Nothing to save: the page has no energies for the number of channels of the samples in this range." };
    }
    W.dataFiles = dataFiles;                                // (for checking the files against the figure)
    const csvBtn = $(".fw-csv", el), csvSays = csvBtn.title;
    let csvTimer = null, csvAt = "";
    // the words on a save that gave nothing hold for the data and the range they were said of
    const csvOf = () => { const Cd = D.craft[W.n] || {}; return [W.n, A.a, A.b, C.stack, Cd.banner, Cd.due].join("|"); }, csvNot = (words) => { csvBtn.title = words; csvAt = csvOf(); };
    W.csvWords = () => { if (csvAt && csvAt !== csvOf()) { csvBtn.title = csvSays; csvAt = ""; } };
    csvBtn.addEventListener("click", () => {
      if (!W.n || !W.panel.rows) return;
      let out;
      try { out = dataFiles(); } catch (err) { console.error(err); csvNot("The data could not be saved."); return; }
      if (!out || out.files.length < 2) { csvNot(out && out.lacks ? out.lacks : out && out.held ? "Nothing to save: the times of the samples drawn lie outside this range." : "There is no data in this range to save."); return; }
      const blob = zipBlob(out.files.map(f => ({ name: `${out.folder}/${f.name}`, text: f.text })));
      const url = URL.createObjectURL(blob), link = Object.assign(document.createElement("a"), { href: url, download: `${out.folder}.zip` });
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      csvBtn.innerHTML = SAVED; csvBtn.classList.add("done"); csvBtn.title = csvSays; csvAt = "";
      clearTimeout(csvTimer);
      csvTimer = setTimeout(() => { csvBtn.innerHTML = CSV; csvBtn.classList.remove("done"); }, 1600);
    });
    $(".fw-sb", el).addEventListener("click", () => { W.sideOpen = !W.sideOpen; renderSide(); relayout(); });
    W.setStack = (keys) => { C.stack = keys; renderSide(); W.redraw(); };
    W.openTools = (tab) => { W.sideOpen = true; if (tab) W.tab = tab; renderSide(); relayout(); };
    new ResizeObserver(() => W.redraw()).observe($(".fw-main", el));
    /** Fetch this window's data again and draw it (real time: GOES every two minutes; `asked`: by the note's button, and MMS's too); a range the viewer
     *  has not trimmed moves with the present. */
    W.reload = async (asked = false) => {
      const k = W.n;
      if (k == null || !LIVE || (CRAFT[k].mission === "mms" && !asked)) return;
      const old = D.craft[k], back = SRC.forget(k);
      delete D.craft[k];
      try { await (CRAFT[k].mission === "mms" ? loadCraft : loadMission)(D, k); } catch (e) { D.craft[k] = old; back(); return; }
      if (W.n !== k) return;
      const data = D.craft[k], [h0, h1] = A.home || [];
      Object.assign(W.view, { sv: data.sv, bu: data.bu, segs: data.segs, erange: data.erange, kind: data.kind, relabel: data.relabel || null, lazyDone: data.lazyDone || null });
      W.note();
      const [a, b] = host.span();
      if (!host.app && A.a === h0 && A.b === h1) { A.home = [a, b]; A.setFocus(a, b); } else W.redraw();
    };
    W.rangeText();
    pickerMenu();                                            // (another craft can be picked before the first one's data have come, or when they do not)
    W.ready = W.setCraft(n0);
    return W;
  }

  // ───────────────────────── the SDO window (Helios's SDOSunPanel) ─────────────────────────
  // The Sun as SDO saw it, following the view's time: a film strip of pictures across the view's track, fetched once and
  // held, the one nearest the time bar on screen, and the one nearest the exact instant fetched when a scrub settles. They
  // are Helioviewer's renders of the AIA/HMI archive (takeScreenshot, 512 px; 1024 px in a pinned window); at the present,
  // unscrubbed, the observatory's own latest 1024-px frame. Both are public.
  //
  // Every picture is its own exposure (2026-12-24). Helioviewer answers a time with its nearest exposure, however far away
  // that is: for 2016-08-03 12:00 one of the day before, for January 2001 its first of June 2010. So it is asked first which
  // exposure is nearest (getClosestImage), then for the render at that exposure's own second. What is on screen, the time
  // under it and the file saved are then one exposure, at any size. None farther from the moment than SUN_REACH is shown.
  const SDO_CH = [
    ["0193", "193", 11, "#c9a648", "2010-06-02T00:05:32Z", "AIA 193 Å — Fe XII, ~1.2 MK corona: loops, coronal holes, flare arcades"],
    ["0304", "304", 13, "#d8663a", "2010-06-02T00:05:39Z", "AIA 304 Å — He II, ~50,000 K chromosphere and transition region: prominences, filaments"],
    ["0171", "171", 10, "#e6c24d", "2010-06-02T00:05:36Z", "AIA 171 Å — Fe IX, ~0.6 MK quiet corona and upper transition region: fine loops"],
    ["0211", "211", 12, "#b86ad8", "2010-06-02T00:05:38Z", "AIA 211 Å — Fe XIV, ~2 MK active-region corona"],
    ["0131", "131", 9, "#5fc4d6", "2010-06-02T00:05:35Z", "AIA 131 Å — Fe VIII / XXI, flaring plasma to ~10 MK"],
    ["0094", "94", 8, "#7ebb6a", "2010-06-02T00:05:33Z", "AIA 94 Å — Fe XVIII, ~6 MK flaring regions"],
    ["HMIB", "HMI B", 19, "#bfbfbf", "2010-12-06T06:53:41Z", "HMI line-of-sight magnetogram — photospheric field, white toward you"],
    ["HMIIC", "HMI IC", 18, "#e0a860", "2010-12-06T06:53:41Z", "HMI continuum — the visible photosphere: sunspots"],
  ].map(([id, label, hv, tint, from, blurb]) => ({ id, label, hv, tint, from: Date.parse(from), blurb, name: id.startsWith("HMI") ? label : `AIA ${label} Å` }));
  // (from: the channel's first exposure at Helioviewer, asked 2026-12-24)
  const SDO_QUAD = ["0193", "0304", "0171", "HMIB"];
  const SDO_BY = Object.fromEntries(SDO_CH.map(c => [c.id, c]));
  const SDO_STRIP = { one: 20, quad: 8 };                  // moments per channel (Helios: 30 and 10; fewer on the web, where a picture is ~300 kB)
  /** Farther from the moment than this, a picture is not of that time (Helios's EpochPicture.reach). */
  const SUN_REACH = 6 * 3600e3;
  // (checked on 19 headers of 2010 to 2026: the archive's time is DATE-OBS; T_OBS is half an AIA exposure later, and 22.5 s later for HMI)
  const SUN_TIMES = "The time is the start of the exposure, as Helioviewer's archive gives it. AIA exposes for up to 3 seconds. HMI's pictures combine 45 seconds, centered about 22 seconds after that time.";
  const isoS = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  // 4.8″/px × 512 px (or 2.4″ × 1024) = 2458″ across: the full disc (~1920″) with a margin
  const hvURL = (ch, ms, px) => `https://api.helioviewer.org/v2/takeScreenshot/?date=${isoS(ms)}&imageScale=${px === 512 ? 4.8 : 2.4}&layers=%5B${ch.hv},1,100%5D&x0=0&y0=0&width=${px}&height=${px}&display=true&watermark=false`;
  const sdoLatest = (ch, salt) => `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_${ch.id}.jpg?r=${Math.floor(Date.now() / 900e3)}${salt ? `-${salt}` : ""}`;
  const RELOAD = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.6v2.6h-2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** What Helioviewer holds of one channel, as far as it was asked. "E is nearest to t" also says that nothing else lies closer to t than E does. So the
   *  same answer holds for every moment between E and t, and two moments with the same exposure answer all between them. Times are ms at whole seconds. */
  function sunShelf() {
    let asked = [], gaps = [];                                // [{ t, d, at }]: a moment, how far its exposure is, when asked; the stretches known to be empty, apart
    const known = new Map();                                 // the exposures heard of, by id: { id, ms }
    function sum() {
      gaps = [];
      for (const [a, b] of asked.filter(q => q.d > 0).map(q => [q.t - q.d, q.t + q.d]).sort((p, q) => p[0] - q[0])) {
        const last = gaps[gaps.length - 1];
        if (last && a < last[1]) last[1] = Math.max(last[1], b); else gaps.push([a, b]);
      }
    }
    const empty = (a, b) => a >= b || gaps.some(g => g[0] <= a && b <= g[1]);
    return {
      /** Helioviewer said at `at` that `e` is nearest to t. */
      put(t, e, at) { known.set(e.id, { id: e.id, ms: e.ms }); asked.push({ t, d: Math.abs(e.ms - t), at }); sum(); },
      /** The exposure nearest t, or null while that is not known. */
      nearest(t) {
        let best = null;
        for (const e of known.values()) if (!best || Math.abs(e.ms - t) < Math.abs(best.ms - t)) best = e;
        const d = best && Math.abs(best.ms - t);
        return best && empty(t - d, t + d) ? best : null;
      },
      /** Whether nothing is known to lie between a and b. */
      empty,
      /** Pictures of the last two days still arrive: what was missing there then is asked again. */
      forget() { asked = asked.filter(q => q.d <= 90e3 || q.t < q.at - 2 * 864e5); sum(); },
    };
  }
  /** Helioviewer's answers to "which exposure is nearest?" (js/corona.js asker, in a sandboxed frame). One from before the channel's first exposure or
   *  from after the present is no answer; 10 minutes are allowed for a clock that is slow. */
  function sunLookups() {
    if (!window.CORONA) return { ask: () => Promise.resolve("failed"), close() {} };
    const helio = window.CORONA.asker(), from = (hv) => (SDO_CH.find(c => c.hv === hv) || { from: -Infinity }).from;
    return { close: helio.close, ask: (hv, ms, most) => helio.ask(hv, ms, most).then(e => (e && e !== "failed" && !(e.ms >= from(hv) && e.ms <= Date.now() + 600e3) ? "failed" : e)) };
  }
  /** An image, or null on an error or after 40 s. `drop`: a set that holds, while the request lasts, the function that ends it. */
  function loadImg(url, drop = new Set()) {
    return new Promise((res) => {
      const im = new Image(), over = (r) => { clearTimeout(timer); drop.delete(end); im.onload = im.onerror = null; res(r); }, end = () => { over(null); im.src = ""; }, timer = setTimeout(end, 40000);
      drop.add(end);
      im.decoding = "async"; im.alt = "";
      im.onload = () => over(im); im.onerror = () => over(null);
      im.src = url;
    });
  }
  /** A Helioviewer screenshot (2048 px, 1.2″/px) of the exposure at `ms`, asked for by the sandboxed helper page hv-frame.html: Helioviewer
   *  answers other sites only through a JSONP callback, and the script it returns runs there, with no origin, not here.
   *  { id, took: ms until its file began when the helper looked at it }; only these two numbers come back. null when Helioviewer
   *  did not answer within 45 s, or has an error or a web page where the file should be. */
  function hvShot(ch, ms) {
    return new Promise((res) => {
      const f = document.createElement("iframe");
      f.hidden = true; f.setAttribute("sandbox", "allow-scripts"); f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
      const on = (e) => {
        if (e.source !== f.contentWindow || !e.data || typeof e.data !== "object" || !("hvShot" in e.data)) return;
        const id = e.data.hvShot, took = e.data.took;
        done(Number.isInteger(id) && id > 0 && Number.isInteger(took) && took >= 0 && took <= 45000 ? { id, took } : null);
      };
      const timer = setTimeout(() => done(null), 45000);
      function done(r) { clearTimeout(timer); window.removeEventListener("message", on); f.remove(); res(r); }
      window.addEventListener("message", on);
      f.src = `hv-frame.html?v=5#date=${isoS(ms)}&scale=1.2&src=${ch.hv}&px=2048`;
      document.body.appendChild(f);
    });
  }
  /** Helioviewer serves a screenshot by id as an attachment: the browser saves it and the page stays. */
  function hvDownload(id) {
    const a = Object.assign(document.createElement("a"), { href: `https://api.helioviewer.org/v2/downloadScreenshot/?id=${id}`, rel: "noopener noreferrer" });
    document.body.appendChild(a); a.click(); a.remove();
  }
  // The files of all Sun windows come one after another: a link clicked before the last file has begun ends that file. In Safari a clicked link also ends
  // what the page itself is loading, and nothing loads until the file begins. (Tried 2026-12-25 in Chrome and in Safari's engine. A frame for each file
  // would avoid both, but Helioviewer's answers forbid frames, and Safari then refuses the file as well.)
  let hvLine = Promise.resolve(), hvClear = 0;                // hvClear: when the last file has surely begun (performance.now)
  const pause = (ms) => new Promise(r => setTimeout(r, Math.max(0, ms)));
  /** After a link was clicked: when the page can load again, tried with a small file of its own. 20 s at most. */
  async function hvBegun() {
    for (const end = performance.now() + 20e3; performance.now() < end;) {
      await pause(300);
      if (await fetch("hv-frame.html?v=5", { cache: "no-store" }).then(() => true, () => false)) return;
    }
  }
  /** host: { el, pinned (s after T0, or null), now (the page is ?t=now), time() and scrubbed() (the view's clock),
   *  span() (the view's track, s after T0) }. Returns the window the stage moves, minimizes and closes. */
  function SunWindow(host) {
    const el = host.el, pinned = host.pinned;
    el.classList.add("fw", "sunw", "sdow");
    el.innerHTML = `<div class="fw-bar">
        <span class="tl"><button class="tl-c" aria-label="Close"></button><button class="tl-m" aria-label="Minimize"></button><button class="tl-z" aria-label="Fill the screen"></button></span>
        <span class="sun-name"><i class="sw" style="--c:${CRAFT.sdo.col}"></i>SDO<em>the Sun · AIA and HMI</em></span>
        ${pinned != null ? `<span class="fw-pin" title="Pinned: opened while the time machine was at this moment">${clock(pinned)} UTC</span>` : ""}
      </div>
      <div class="sun-tools">
        <span class="sun-chips">${SDO_CH.map(c => `<button data-ch="${c.id}" style="--tint:${c.tint}" title="${esc(c.blurb)}">${c.label}</button>`).join("")}</span>
        <label class="sun-quad" title="193 · 304 · 171 · HMI magnetogram at once"><input type="checkbox">Quad</label>
        <button class="fw-ic sun-dl" aria-label="Download the picture on screen">${SAVE}</button>
        <button class="fw-ic sun-re" aria-label="Reload the pictures" title="Reload the pictures">${RELOAD}</button>
      </div>
      <div class="sun-body"><div class="sun-grid"></div><p class="sun-bar" hidden></p></div>
      <div class="sun-foot"><span class="sun-blurb" role="status"></span><span class="sun-src"></span></div>
      <span class="fw-grip" aria-hidden="true"></span>`;
    const grid = $(".sun-grid", el), barEl = $(".sun-bar", el), blurbEl = $(".sun-blurb", el), srcEl = $(".sun-src", el), dl = $(".sun-dl", el);
    const st = { ch: "0193", quad: false, salt: 0 };
    const W = { n: "sdo", el, host };
    const LANES = 3, PX = pinned != null ? 1024 : 512, sec = (ms) => Math.round(ms / 1000) * 1000, clockNow = () => Math.floor(Date.now() / 1000) * 1000;
    let dead = false, settled = true, settleTimer = null, lastKey = "";
    // what was read and what is on its way, all of it forgotten by Reload. top: the present as it was when this began; no picture is newer
    let held, road, top, silent, helio;
    function begin() {
      if (road) { road.gone = true; road.drop.forEach(f => f()); helio.close(); }
      held = new Map(); road = { n: 0, drop: new Set(), gone: false }; top = clockNow(); silent = { look: 0, picture: 0, stop: false }; helio = sunLookups();
    }
    begin();
    /** A channel's shelf: shots by exposure { id, ms, im }, busy and tried by request (an exposure's id, or a moment), strips by length. */
    const channel = (ch) => { let A = held.get(ch.id); if (!A) held.set(ch.id, A = { ch, shelf: sunShelf(), shots: new Map(), busy: new Set(), tried: new Map(), strips: new Map() }); return A; };
    const shown = () => (st.quad ? SDO_QUAD : [st.ch]).map(id => SDO_BY[id]);
    const cur = () => sec(T0 + (pinned ?? host.time()) * 1000);   // the instant on screen, ms
    /** live: the present, unscrubbed (the latest frame); single: a pinned window (one picture, of its moment); strip. */
    const mode = () => (pinned != null ? "single" : host.now && !host.scrubbed() ? "live" : "strip");
    const near = (e, t) => Math.abs(e.ms - t) <= SUN_REACH;
    /** The moments of the channel's strip: across the track, none before its first exposure or past the present. */
    function strip(A) {
      const n = st.quad ? SDO_STRIP.quad : SDO_STRIP.one;
      if (!A.strips.has(n)) {
        const [a, b] = host.span().map(s => sec(T0 + s * 1000)), z = Math.min(b, top);
        A.strips.set(n, z - a < 600e3 ? [] : Array.from({ length: n }, (_, i) => sec(a + (z - a) * i / (n - 1))).filter(t => t >= A.ch.from));
      }
      return A.strips.get(n);
    }
    /** What is known of the picture of moment t: { is: "held", "none" (no exposure near it), "failed", "busy" or "wanted" }, with the exposure e or the
     *  moment q to ask for. `nearest`: which exposure is nearest is wanted even where none is near. */
    function find(A, t, nearest = false) {
      const q = Math.min(t, top), e = A.shelf.nearest(q), key = e ? e.id : q, of = (is) => ({ is, e, q, key });
      if (e ? !near(e, t) : !nearest && A.shelf.empty(t - SUN_REACH, Math.min(t + SUN_REACH, top))) return of("none");
      if (e && A.shots.has(e.id)) return of("held");
      return of(A.busy.has(key) ? "busy" : A.tried.get(key) ? "failed" : "wanted");
    }
    /** The picture in hand nearest the moment, if one is near. */
    function best(A, t) {
      let s = null;
      for (const p of A.shots.values()) if (near(p, t) && (!s || Math.abs(p.ms - t) < Math.abs(s.ms - t))) s = p;
      return s;
    }
    /** What to ask Helioviewer for next, or null: the picture on screen, once the time bar rests, then the strip's, nearest the time bar first. */
    function next() {
      const m = mode(), t = cur(), all = m === "live" ? [] : shown().filter(ch => t >= ch.from || m === "strip").map(channel);
      const here = settled ? all.filter((A) => { const s = m === "strip" && best(A, t); return t >= A.ch.from && !(s && Math.abs(s.ms - t) <= 60e3); }) : [];
      for (const A of here) { const f = find(A, t, true); if (f.is === "wanted") return { A, ...f }; }
      if (silent.stop) return null;
      if (m === "strip") {
        const rest = all.flatMap((A) => {
          const ts = strip(A), f = ts.length && find(A, t, true), far = f && f.e && Math.abs(f.e.ms - f.q) > 1800e3;   // in a gap the strip's two ends answer for most of it
          return ts.map((x, i) => ({ A, x, d: far && (i === 0 || i === ts.length - 1) ? 0 : Math.abs(x - t) }));
        }).sort((p, q) => p.d - q.d);
        for (const r of rest) { const f = find(r.A, r.x); if (f.is === "wanted") return { A: r.A, ...f }; }
      }
      for (const A of here) { const f = find(A, t, true); if (f.is === "failed" && A.tried.get(f.key) < 2) return { A, ...f }; }   // what failed on screen once more, when the rest is in
      return null;
    }
    // three requests at a time, a download's before a picture's; no picture's while a file is about to begin (hush)
    const files = [];
    let saving = 0, hush = false;
    function pump() {
      if (dead) { files.splice(0).forEach(f => f()); return; }   // (a download that waits here would hold up the other windows')
      while (road.n + saving < LANES) {
        if (files.length) { saving++; files.shift()(); continue; }
        if (hush) break;
        const j = next();
        if (!j) break;
        ask(j);
      }
    }
    function ask({ A, e, key, q }) {
      const r = road, kind = e ? "picture" : "look", t0 = performance.now();
      r.n++; A.busy.add(key);
      (e ? loadImg(hvURL(A.ch, e.ms, PX), r.drop) : helio.ask(A.ch.hv, q, 15e3)).then((x) => {
        if (dead || r.gone) return;                            // the window closed, or was reloaded: an answer to what is gone
        let late = false;
        r.n--; A.busy.delete(key);
        if (x && x !== "failed") {
          silent[kind] = 0; A.tried.delete(key);
          if (e) keep(A, e, x); else A.shelf.put(q, x, Date.now());
        } else {
          late = performance.now() - t0 > 12e3;
          const n = late ? 2 : 1;                                // no answer at all: it is not waited for twice
          A.tried.set(key, (A.tried.get(key) || 0) + n); silent[kind] += n;
        }
        silent.stop = silent.look >= 6 || silent.picture >= 6;   // one of the two is not answered: only the moment on screen is asked for, until it is
        draw();
        if (late) setTimeout(pump, 200); else pump();          // (those begun together end together: none is begun between them)
      });
    }
    /** A picture in hand. Those off the strips are capped: the one farthest from where the viewer is looking goes. */
    function keep(A, e, im) {
      im.alt = `${A.ch.name}, ${when(e.ms)} UTC`;
      A.shots.set(e.id, { id: e.id, ms: e.ms, im });
      const on = new Set([...A.strips.values()].flat().map(t => (A.shelf.nearest(Math.min(t, top)) || {}).id)), t = cur(), off = [...A.shots.values()].filter(s => !on.has(s.id));
      if (off.length > 12) A.shots.delete(off.sort((p, q) => Math.abs(q.ms - t) - Math.abs(p.ms - t))[0].id);
    }
    /** The time bar rests: the picture nearest its exact moment. */
    function settle() {
      settled = true;
      if (mode() === "strip" && clockNow() - top > 600e3) { top = clockNow(); for (const A of held.values()) A.shelf.forget(); }
      draw(); pump();
    }

    // ── words ──
    const when = (ms) => isoS(ms).slice(0, 19).replace("T", " "), day = (ms) => when(ms).slice(0, 10), size = (a) => (a <= 90e3 ? `${Math.round(a / 1000)} s` : a < 7200e3 ? `${Math.round(a / 60e3)} min` : `${(a / 3600e3).toFixed(1)} h`);
    /** The time alone, with its day where that is not `ref`'s. */
    const at = (ms, ref) => (day(ms) === day(ref) ? when(ms).slice(11) : when(ms));
    /** How far a picture is from the moment on screen, where that is more than 90 s. */
    const off = (ms, t) => (Math.abs(ms - t) <= 90e3 ? "" : ` · ${ms > t ? "+" : "−"}${size(Math.abs(ms - t))}`);
    const begins = (ch) => `SDO's ${ch.id.startsWith("HMI") ? "HMI images begin on 6 December 2010" : "AIA images begin on 2 June 2010"}.`;
    /** One channel at the moment on screen: { s: its picture }, or { says: why there is none, busy, why: the same in a few words, for the button }. */
    function look(ch) {
      const t = cur();
      if (t < ch.from) return { says: `${begins(ch)} Before SDO, the Sun view's globe is built from SOHO EIT.`, why: `has none before ${ch.id.startsWith("HMI") ? "6 December" : "2 June"} 2010` };
      const A = channel(ch), s = best(A, t), f = find(A, t);
      if (s) return { s, sharper: settled && Math.abs(s.ms - t) > 60e3 && /busy|wanted/.test(f.is) };
      if (f.is === "none") return { says: `No ${ch.name} image within 6 hours of this time.${f.e ? ` The nearest is from ${when(f.e.ms).slice(0, 16)} UTC.` : ""}`, why: "has none within 6 hours" };
      const strips = mode() === "strip" && !silent.stop && strip(A).some(x => /busy|wanted/.test(find(A, x).is));
      if (A.busy.size || strips || (settled && (f.is === "wanted" || (f.is === "failed" && !silent.stop && A.tried.get(f.key) < 2))))
        return { says: mode() === "strip" ? "loading the Sun over this window…" : "loading the Sun at this moment…", busy: true, why: "is still loading" };
      if (f.is === "wanted" && !silent.stop) return { says: "The picture is fetched when the time bar rests.", why: "is not loaded yet" };
      return { says: "Helioviewer did not answer.", why: "did not come" };
    }
    /** The present: NASA's latest frame, which carries its own printed time. */
    function latest(ch, box) {
      const url = sdoLatest(ch, st.salt);
      if (box.dataset.url !== url) {
        box.dataset.url = url; box.dataset.is = "busy";
        tell(box, "loading SDO's latest frame…", true);
        loadImg(url).then((im) => {
          if (dead || box.dataset.url !== url) return;
          box.dataset.is = im ? "here" : "failed";
          if (im) { im.alt = `${ch.name}, SDO's latest frame`; put(box, im); } else tell(box, "No frame from sdo.gsfc.nasa.gov");
          draw();
        });
      }
      return box.dataset.is === "here" ? { live: true } : { why: box.dataset.is === "busy" ? "is still loading" : "did not come" };
    }
    function put(box, im) { box.dataset.says = ""; if (box.firstChild !== im) box.replaceChildren(im); }
    function tell(box, text, busy) {
      if (box.dataset.says === text) return;
      box.dataset.says = text;
      box.innerHTML = `<p class="sun-note">${busy ? '<i class="sun-spin"></i>' : ""}${esc(text)}</p>`;
    }
    let cells = [], said = "", saidTimer = null, busy = false;   // cells: what is on screen, by channel
    function draw() {
      if (dead) return;
      const chans = shown(), m = mode(), t = cur();
      grid.classList.toggle("quad", st.quad);
      const key = `${m}|${chans.map(x => x.id).join(",")}`;
      if (key !== lastKey) {                                   // a new layout: fresh cells
        lastKey = key;
        grid.innerHTML = chans.map(ch => `<div class="sun-cell">${st.quad ? `<b>${ch.label}<i></i></b>` : ""}<div class="sun-img" data-ch="${ch.id}"></div></div>`).join("");
      }
      const boxes = [...grid.querySelectorAll(".sun-img")];
      cells = chans.map((ch, i) => {
        const c = m === "live" ? latest(ch, boxes[i]) : look(ch);
        if (c.s) put(boxes[i], c.s.im); else if (c.says) tell(boxes[i], c.says, c.busy);
        return { ch, ...c };
      });
      $$(".sun-chips button", el).forEach(b => b.setAttribute("aria-pressed", String(!st.quad && b.dataset.ch === st.ch)));
      $(".sun-quad input", el).checked = st.quad;
      // whose the pictures are and when each was taken: in Quad beside each channel's name, with how far apart they are at the foot
      const here = cells.filter(c => c.s), ms = here.map(c => c.s.ms), from = cells.some(c => c.sharper) ? "sharpening…" : "Helioviewer";
      if (st.quad) grid.querySelectorAll(".sun-cell b i").forEach((e, i) => { const s = cells[i].s; e.textContent = s ? ` · ${at(s.ms, ms[0])}${off(s.ms, t)}` : ""; });
      srcEl.textContent = m === "live" ? "latest frame · NASA/SDO" : !ms.length ? ""
        : !st.quad ? `${when(ms[0])} UTC${off(ms[0], t)} · ${from}`
        : `${day(ms[0])} UTC${ms.length > 1 ? ` · pictures ${size(Math.max(...ms) - Math.min(...ms))} apart` : ""} · ${from}`;
      srcEl.title = m !== "live" && ms.length ? SUN_TIMES : "";
      // progress while a strip fills: the pictures already in hand stay on screen
      const all = m === "strip" && !silent.stop ? chans.map(channel).flatMap(A => strip(A).map(x => find(A, x).is)) : [], done = all.filter(is => is !== "busy" && is !== "wanted").length;
      barEl.hidden = done === all.length;
      if (!barEl.hidden) barEl.innerHTML = `<span style="--p:${(done / all.length * 100).toFixed(1)}%"></span>${done}/${all.length} frames`;
      button();
    }

    // ── the download: what is on screen, at 2048 px, from Helioviewer; each picture asked for at its exposure's own time ──
    const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0]);
    /** The pictures that are not there: "HMI B has none within 6 hours. 304 and 171 are still loading." */
    const without = (cs, quad) => [...new Set(cs.map(c => c.why))].map((why) => {
      const of = cs.filter(c => c.why === why).map(c => c.ch);
      return !quad ? `${of[0].name} ${why.replace("none", "no image")}.` : `${list(of.map(ch => ch.label))} ${of.length > 1 ? why.replace(/^is/, "are").replace(/^has/, "have") : why}.`;
    }).join(" ");
    function button() {
      const m = mode(), ready = cells.filter(c => c.s || c.live), not = cells.filter(c => !c.s && !c.live);
      if (ready.length && /^Nothing/.test(said)) said = "";   // it has come meanwhile
      const blurb = said || (st.quad ? "AIA 193 · 304 · 171 Å and the HMI line-of-sight magnetogram" : SDO_BY[st.ch].blurb);
      if (blurbEl.textContent !== blurb) blurbEl.textContent = blurb;
      el.classList.toggle("told", !!said);
      dl.setAttribute("aria-disabled", String(!ready.length && !busy));
      dl.title = busy ? "Asking Helioviewer for the picture…" : !ready.length ? `Nothing to save. ${without(not, st.quad)}`
        : (m === "live" ? "Download the newest picture in Helioviewer's archive as a 2048-px PNG. It can be older than the one on screen."
          : "Download the picture on screen as a 2048-px PNG, rendered by Helioviewer.") + (st.quad ? " One file per channel." : "") + (not.length ? ` ${without(not, st.quad)}` : "");
    }
    /** What came of a download, in the place of the channel's description, for a while. */
    function report(text, how) {
      clearTimeout(saidTimer);
      said = text; dl.classList.remove("done", "failed"); if (how) dl.classList.add(how);
      dl.innerHTML = how === "done" ? SAVED : SAVE;
      saidTimer = setTimeout(() => { said = ""; dl.innerHTML = SAVE; dl.classList.remove("done", "failed"); if (!dead) button(); }, 10e3);
      button();
    }
    /** A request's turn among the window's three; its end is told with the function it gets. In a window that was closed it comes at once. */
    const turn = () => new Promise(r => { files.push(() => r(() => { saving--; pump(); })); pump(); });
    async function download() {
      if (busy) return;
      const m = mode(), t = clockNow(), quad = cells.length > 1, not = cells.filter(c => !c.s && !c.live).map(c => ({ ch: c.ch, why: c.why }));
      const picks = cells.filter(c => c.s || c.live).map(c => ({ ch: c.ch, ms: c.s ? c.s.ms : null }));   // fixed here: no later click changes it
      if (!picks.length) { report(`Nothing to save. ${without(not, quad)}`); return; }
      busy = true; said = ""; dl.classList.remove("done", "failed"); dl.classList.add("busy"); button();
      const sent = [], mute = [], archive = m === "live" ? sunLookups() : null;
      async function save(p) {
        if (p.ms == null) {                                    // the present: the newest exposure in Helioviewer's archive
          const over = await turn(), e = dead ? null : await archive.ask(p.ch.hv, t, 15e3);
          over();
          if (!e || e === "failed") { mute.push(p.ch.label); return; }
          if (!near(e, t)) { not.push({ ch: p.ch, why: "has none within 6 hours" }); return; }
          p.ms = e.ms;
        }
        const over = await turn(), r = dead ? null : await hvShot(p.ch, p.ms);
        over();
        if (!r) { mute.push(p.ch.label); return; }
        await pause(hvClear - performance.now());
        hush = true;                                           // what this window has on its way ends first
        for (const end = performance.now() + 8e3; !dead && road.n && performance.now() < end;) await pause(50);
        if (dead) return;
        hvDownload(r.id); sent.push(p); hvClear = performance.now() + r.took + 3000;
        await hvBegun();
        hush = false; pump();
      }
      for (const p of picks) await (hvLine = hvLine.then(() => (dead ? null : save(p))).catch(() => { mute.push(p.ch.label); }));
      if (archive) archive.close();
      busy = false; dl.classList.remove("busy");
      if (dead) return;
      const n = picks.length + not.filter(c => !picks.some(p => p.ch === c.ch)).length, rest = [mute.length ? `It did not answer for ${list(mute)}.` : "", without(not, quad)].filter(Boolean).join(" ");
      if (!sent.length) report(mute.length ? `Helioviewer did not answer. Try again in a moment.${not.length ? ` ${without(not, quad)}` : ""}` : `Nothing to save. ${without(not, quad)}`, "failed");
      else if (!quad) report(archive ? `Helioviewer sent its newest ${sent[0].ch.name} picture, from ${when(sent[0].ms)} UTC.` : `Helioviewer sent ${sent[0].ch.name} from ${when(sent[0].ms)} UTC.`, "done");
      else report([archive ? `Helioviewer sent its newest: ${sent.map(p => `${p.ch.label} from ${at(p.ms, t)}`).join(", ")} UTC.` : `Helioviewer sent ${sent.length < n ? `${sent.length} of ${n}` : n} pictures.`, rest].filter(Boolean).join(" "), "done");
    }
    el.addEventListener("click", (e) => {
      if (e.target.closest(".sun-dl")) { download(); return; }
      const b = e.target.closest(".sun-chips button");
      if (b) { st.ch = b.dataset.ch; st.quad = false; draw(); pump(); return; }
      if (e.target.closest(".sun-re")) { clearTimeout(settleTimer); settled = true; begin(); st.salt++; lastKey = ""; draw(); pump(); }
    });
    $(".sun-quad input", el).addEventListener("change", (e) => { st.quad = e.target.checked; draw(); pump(); });
    W.redraw = () => { draw(); pump(); };
    /** The view's time moved: the picture in hand nearest it, and the one nearest its exact moment once the scrub settles. */
    W.onTime = () => {
      if (pinned != null) return;
      settled = false;
      draw(); pump();
      clearTimeout(settleTimer);
      settleTimer = setTimeout(settle, 700);
    };
    const tick = setInterval(() => { if (mode() === "live" && !el.hidden) draw(); }, 60e3);   // the latest frame, every 15 min
    W.destroy = () => { dead = true; road.drop.forEach(f => f()); helio.close(); pump(); clearInterval(tick); clearTimeout(settleTimer); clearTimeout(saidTimer); };
    draw(); pump();
    return W;
  }

  // ───────────────────────── the Mars rung's imagery windows (Helios's MarsSurfacePanels) ─────────────────────────
  // A rover's raw images of the sol on screen, and MRO's HiRISE images of the UTC day, opened like every other craft's
  // window: a click on its ring in the Mars view. Built on the SDO window's pattern, as Helios builds them: a header with
  // the place and the chips, one large frame that follows the time bar, the day's frames as a strip, and a footer
  // saying where the pixels came from. Sources (Helios's docs/MARS.md §3): NASA's raw-image feeds and MMGIS traverses on
  // mars.nasa.gov, Centro de Astrobiología's REMS outreach summaries, and the PDS Geosciences Node's Orbital Data Explorer.
  const MARS_WIN = new Set(["mro", "perseverance", "curiosity"]);
  // pictures and pages from their own hosts over https only: a feed could hand over another scheme or host. Curiosity's
  // feed gives the pictures of 2012 to mid-2020 (sol 0 to past sol 2780) at mars.jpl.nasa.gov, which NASA sends on to the same path on
  // mars.nasa.gov. The page's policy (app.html, img-src) names only the latter, so the address is written so at once.
  const nasaURL = (u) => (typeof u === "string" && /^https:\/\/([a-z0-9-]+\.)*nasa\.gov\//i.test(u) ? u.replace(/^https:\/\/mars\.jpl\.nasa\.gov\//i, "https://mars.nasa.gov/") : null);
  const hiriseURL = (u) => (typeof u === "string" && /^https:\/\/hirise\.lpl\.arizona\.edu\//i.test(u) ? u : null);
  const utcAt = (s) => { if (typeof s !== "string" || !s) return null; const t = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + "Z"); return Number.isFinite(t) ? t : null; };
  const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10), utcHM = (ms) => new Date(ms).toISOString().slice(11, 16), utcStamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
  const LINK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V13h-8.5V4.5H7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** A camera's family for the chips (MarsCameraFamily.of): the feeds name each image by its camera (NAVCAM_LEFT, MCZ_RIGHT,
   *  FHAZ_LEFT_B, MAHLI …). */
  const CAM_ORDER = ["navcam", "mastcam", "hazcam", "rmi", "arm", "heli", "sky", "descent", "other"];
  function camFamily(inst) {
    const s = String(inst || "").toUpperCase();
    if (s.includes("HELI")) return "heli";                    // Ingenuity's (HELI_NAV, HELI_RTE), in Perseverance's feed
    if (s.includes("NAV")) return "navcam";
    if (s.includes("MCZ") || s.startsWith("MAST")) return "mastcam";
    if (s.includes("HAZ")) return "hazcam";
    if (s.includes("SUPERCAM") || s.includes("CHEMCAM")) return "rmi";
    if (s.includes("WATSON") || s.includes("SHERLOC") || s.includes("MAHLI") || s.includes("PIXL")) return "arm";
    if (s.includes("SKY") || s.includes("CACHE")) return "sky";
    if (s.includes("EDL") || s.includes("MARDI") || s.includes("LCAM")) return "descent";
    return "other";
  }
  const percy = (k) => k === "perseverance";
  const camLabel = (f, k) => ({ navcam: "Navcam", mastcam: percy(k) ? "Mastcam-Z" : "Mastcam", hazcam: "Hazcam", rmi: percy(k) ? "SuperCam" : "ChemCam",
    arm: percy(k) ? "SHERLOC" : "MAHLI", heli: "Ingenuity", sky: "Sky / cache", descent: "Descent", other: "Other" }[f]);
  const camBlurb = (f, k) => ({
    navcam: "Navigation cameras on the mast: wide black-and-white (Curiosity) or color (Perseverance) views for driving",
    mastcam: percy(k) ? "Mastcam-Z: the zoomable color stereo pair on the mast (ASU)" : "Mastcam: the color science cameras on the mast (MSSS)",
    hazcam: "Hazard-avoidance cameras, low on the body, front and rear",
    rmi: percy(k) ? "SuperCam's Remote Micro-Imager: close-ups of laser targets" : "ChemCam's Remote Micro-Imager: close-ups of laser targets",
    arm: percy(k) ? "The arm's close-up cameras: SHERLOC's WATSON (color) and its context imager, and PIXL's" : "MAHLI, the hand-lens color camera on the arm",
    heli: "The cameras of Ingenuity, the helicopter Perseverance carried to Mars",
    sky: "Sky and sample-cache cameras", descent: "Entry, descent and landing cameras", other: "Other cameras" }[f]);
  const ROVER_FEED = {
    perseverance: (sol) => `https://mars.nasa.gov/rss/api/?feed=raw_images&category=mars2020&feedtype=json&sol=${sol}`,
    curiosity: (sol, page) => `https://mars.nasa.gov/api/v1/raw_image_items/?order=sol%20desc,instrument_sort%20asc,sample_type_sort%20asc,date_taken%20desc&per_page=200&page=${page}&condition_1=msl:mission&condition_2=${sol}:sol:gte&condition_3=${sol}:sol:lte`,
  };
  /** One raw image as the window holds it: { id, inst, title, t (ms or null), small, large, page, credit, thumb }. */
  /** `sol`: only that sol's images. For a sol without any, the feed answers with its newest images instead of none
   *  (sol 6, asked 2026-12-21: 25 images of sols 2074 and 2075). */
  function parsePerseverance(d, sol) {
    return (d && Array.isArray(d.images) ? d.images : []).filter(im => im && Number(im.sol) === sol).map((im) => {
      const f = im && im.image_files, small = f && nasaURL(f.small), large = f && (nasaURL(f.large) || nasaURL(f.medium));
      if (!im || typeof im.imageid !== "string" || !small || !large) return null;
      const inst = (im.camera && im.camera.instrument) || "?";
      return { id: im.imageid, inst, title: im.title || inst, t: utcAt(im.date_taken_utc), small, large, page: nasaURL(im.link), credit: im.credit || "NASA/JPL-Caltech",
               thumb: String(im.sample_type || "").toLowerCase() === "thumbnail" };
    }).filter(Boolean);
  }
  function parseCuriosity(d, sol) {
    const items = (d && Array.isArray(d.items) ? d.items : []).filter(it => it && Number(it.sol) === sol).map((it) => {
      const url = it && (nasaURL(it.https_url) || nasaURL(it.url));
      if (!it || typeof it.imageid !== "string" || !url) return null;
      const inst = it.instrument || "?", sample = String((it.extended && it.extended.sample_type) || "").toLowerCase();
      // a path on mars.nasa.gov, checked after joining ("@evil.example/…" would have made another host)
      const page = typeof it.link === "string" && it.link.startsWith("/") ? nasaURL(`https://mars.nasa.gov${it.link}`) : null;
      return { id: it.imageid, inst, title: it.title || inst, t: utcAt(it.date_taken), small: url, large: url, page: page && new URL(page).host === "mars.nasa.gov" ? page : null,
               credit: it.image_credit || "NASA/JPL-Caltech/MSSS", thumb: sample === "thumbnail" || it.is_thumbnail === true };
    }).filter(Boolean);
    return { items, more: !!(d && d.more) };
  }
  /** HiRISE observations of the ODE answer, one per id (its COLOR and RED products joined): { id, t, lat, lon, thumb,
   *  browse, page }, by time. */
  function parseHirise(d) {
    const res = d && d.ODEResults, P = res && res.Products && res.Products.Product, list = Array.isArray(P) ? P : P ? [P] : [], by = new Map();
    for (const p of list) {
      if (!p || typeof p.pdsid !== "string") continue;
      const id = p.pdsid.replace("_COLOR", "").replace("_RED", ""), F = p.Product_files && p.Product_files.Product_file, files = (Array.isArray(F) ? F : F ? [F] : []).map(x => x && x.URL).filter(u => typeof u === "string");
      // (the map-projected product before its ".NOMAP" twin: the same view, and the twin's files are ten times the size)
      const file = (suffix) => { const all = files.filter(u => u.toLowerCase().endsWith(suffix)); return hiriseURL(all.find(u => !/\.nomap\./i.test(u)) || all[0] || null); };
      const lat = parseFloat(p.Center_latitude), lon = parseFloat(p.Center_longitude), t = utcAt(typeof p.Observation_time === "string" ? p.Observation_time.slice(0, 23) : null);
      const o = { id, t, lat, lon, thumb: file(".thumb.jpg") || file(".abrowse.jpg"), browse: file(".browse.jpg"), page: `https://www.uahirise.org/${encodeURIComponent(id)}` };
      const old = by.get(id);
      by.set(id, old ? { id, t: old.t ?? o.t, lat: Number.isFinite(old.lat) ? old.lat : o.lat, lon: Number.isFinite(old.lon) ? old.lon : o.lon, thumb: old.thumb || o.thumb, browse: old.browse || o.browse, page: o.page } : o);
    }
    return [...by.values()].sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  }
  /** Curiosity's REMS summaries by sol (the outreach feed, months behind: 2026-12-21, it ends on sol 4995 of 5109). Its sky
   *  opacity is left out: "Sunny" on all but 3 of its 4745 sols, it is not a measurement. */
  function parseWeather(d) {
    const out = new Map(), num = (v) => (v == null || v === "--" || v === "" ? null : Number.isFinite(+v) ? +v : null), txt = (v) => (typeof v === "string" && v !== "--" ? v : null);
    for (const s of d && Array.isArray(d.soles) ? d.soles : []) {
      const sol = num(s && s.sol);
      if (sol == null) continue;
      out.set(sol, { sol, day: s.terrestrial_date || "", air: [num(s.min_temp), num(s.max_temp)], ground: [num(s.min_gts_temp), num(s.max_gts_temp)], pa: num(s.pressure), uv: txt(s.local_uv_irradiance_index) });
    }
    return out;
  }
  /** ["air −71…−5 °C", "ground −84…4 °C", "777 Pa", "UV moderate"], what the report holds (MarsRoverWindow.weatherText). */
  function weatherFacts(w) {
    const range = (n, r) => (r[0] != null && r[1] != null ? `${n} ${r[0].toFixed(0).replace("-", "−")}…${r[1].toFixed(0).replace("-", "−")} °C` : null);
    const parts = [range("air", w.air), range("ground", w.ground), w.pa != null ? `${w.pa.toFixed(0)} Pa` : null, w.uv ? `UV ${w.uv.replace(/_/g, " ").toLowerCase()}` : null].filter(Boolean);
    return parts.length ? parts : ["no values reported"];
  }
  // kept for the visit: a sol's images, a day's HiRISE list, the REMS feed (each window asks again only through ↻). An
  // empty answer, or a list cut short by a failed page (`partial`), is not kept here or in the browser's Cache Storage
  // (`worth`): the next load asks again, as Helios's MarsRoverClient keeps only lists that hold something.
  const MARS_KEEP = new Map();
  const holds = (v) => !!v && !v.partial && (v instanceof Map ? v.size > 0 : !Array.isArray(v) || v.length > 0);
  const keepOr = (key, make) => {
    if (!MARS_KEEP.has(key)) {
      const p = make().then((v) => { if (!holds(v) && MARS_KEEP.get(key) === p) MARS_KEEP.delete(key); return v; }, (e) => { if (MARS_KEEP.get(key) === p) MARS_KEEP.delete(key); throw e; });
      MARS_KEEP.set(key, p);
    }
    return MARS_KEEP.get(key);
  };
  // `again` (a window's ↻) goes past this page's and the browser's kept copies
  async function roverImages(k, sol, again = false) {
    if (again) MARS_KEEP.delete(`${k}|${sol}`);
    return keepOr(`${k}|${sol}`, async () => {
      if (k === "perseverance") return parsePerseverance(await SRC.json(ROVER_FEED.perseverance(sol), `Perseverance raw images, sol ${sol}`, { again, worth: (d) => parsePerseverance(d, sol).length > 0 }), sol);
      let out = [];
      for (let page = 0; page < 10; page++) {
        let d;
        try { d = parseCuriosity(await SRC.json(ROVER_FEED.curiosity(sol, page), `Curiosity raw images, sol ${sol}${page ? ` (page ${page + 1})` : ""}`, { again, worth: (x) => parseCuriosity(x, sol).items.length > 0 }), sol); }
        catch (e) { if (page === 0) throw e; out.partial = true; break; }
        out = out.concat(d.items);
        if (!d.more || !d.items.length) break;
      }
      return out;
    });
  }
  // (ODE takes maxobtime's date to the end of that day)
  const hiriseDay = (day, again = false) => {
    if (again) MARS_KEEP.delete(`hirise|${day}`);
    return keepOr(`hirise|${day}`, async () => {
      const d = await SRC.json(`https://oderest.rsl.wustl.edu/live2/?query=product&results=fpcm&output=JSON&target=mars&ihid=MRO&iid=HIRISE&pt=RDRV11&minobtime=${day}&maxobtime=${day}&limit=200`,
        `HiRISE images of ${day} (PDS ODE)`, { again, worth: (x) => parseHirise(x).length > 0 });
      return parseHirise(d).filter(o => o.t == null || utcDay(o.t) === day);
    });
  };
  const remsFeed = (again = false) => {
    if (again) MARS_KEEP.delete("rems");
    return keepOr("rems", async () => parseWeather(await SRC.json("https://mars.nasa.gov/rss/api/?feed=weather&category=msl&feedtype=json", "Curiosity's REMS weather", { again, worth: (x) => parseWeather(x).size > 0 })));
  };
  /** Whether ODE lists any HiRISE image after `day` (up to today): then the day's release is out, and an empty day has
   *  none listed. ODE releases HiRISE products in time order, weeks to months after they are taken. null: ODE did not
   *  answer. */
  const hiriseLater = (day) => {
    const next = utcDay(Date.parse(`${day}T00:00:00Z`) + 864e5), today = utcDay(Date.now());
    if (next > today) return Promise.resolve(false);
    return keepOr(`hirise-later|${day}`, async () => {
      const d = await SRC.json(`https://oderest.rsl.wustl.edu/live2/?query=product&results=fpcm&output=JSON&target=mars&ihid=MRO&iid=HIRISE&pt=RDRV11&minobtime=${next}&maxobtime=${today}&limit=1`,
        `HiRISE images after ${day} (PDS ODE)`, { worth: (x) => parseHirise(x).length > 0 });
      return parseHirise(d).length > 0 ? [true] : [];
    }).then((v) => v.length > 0, () => null);
  };

  /** host: { el, pinned (s after T0, or null), time() (the view's clock, s after T0), scene() (the HSO view) }.
   *  kind: "perseverance", "curiosity" or "mro". Returns the window the stage moves, minimizes and closes. */
  function MarsWindow(host, kind) {
    const el = host.el, pinned = host.pinned, M = window.Mars, rover = kind !== "mro", R = rover ? M.ROVERS[kind] : null, C = CRAFT[kind];
    const tint = C.col, owner = {};
    el.classList.add("fw", "sunw", "marsw");
    el.innerHTML = `<div class="fw-bar">
        <span class="tl"><button class="tl-c" aria-label="Close"></button><button class="tl-m" aria-label="Minimize"></button><button class="tl-z" aria-label="Fill the screen"></button></span>
        <span class="sun-name"><i class="sw" style="--c:${tint}"></i>${C.name}<em>${rover ? "raw images · mars.nasa.gov" : "HiRISE · PDS Orbital Data Explorer"}</em></span>
        ${pinned != null ? `<span class="fw-pin" title="Pinned: opened while the time machine was at this moment">${clock(pinned)} UTC</span>` : ""}
      </div>
      <div class="mw-head">
        <div class="mw-row">
          <div class="mw-id"><p class="mw-l1"><i style="--c:${tint}"></i><b></b><span></span></p><p class="mw-l2"></p></div>
          <label class="mw-follow" title="Show the ${rover ? "image" : "observation"} taken nearest the time bar's moment. A click on the strip picks one and stops following."><input type="checkbox" checked>Follow</label>
          <button class="fw-ic mw-re" aria-label="Ask again" title="${rover ? "Ask mars.nasa.gov again" : "Ask the PDS Orbital Data Explorer again"}">${RELOAD}</button>
        </div>
        ${rover ? '<div class="sun-chips mw-chips" role="group" aria-label="Cameras" hidden></div>' : ""}
      </div>
      <div class="sun-body mw-body"><div class="mw-frame"></div></div>
      <div class="mw-strip" style="--tint:${tint}" role="listbox" aria-orientation="horizontal" aria-label="${rover ? "The sol's raw images" : "The day's HiRISE observations"}"></div>
      <div class="sun-foot mw-foot">${kind === "curiosity" ? '<p class="mw-wx" hidden></p>' : ""}<span class="sun-blurb"></span><span class="sun-src"></span></div>
      <span class="fw-grip" aria-hidden="true"></span>`;
    const l1b = $(".mw-l1 b", el), l1s = $(".mw-l1 span", el), l2 = $(".mw-l2", el), idEl = $(".mw-id", el), chipsEl = $(".mw-chips", el), frame = $(".mw-frame", el), strip = $(".mw-strip", el);
    // a line of several facts breaks between two of them, never inside one
    const facts = (list) => list.filter(Boolean).map((s, i, all) => `<span class="mw-fact">${esc(s)}${i < all.length - 1 ? " ·" : ""}</span>`).join(" ");
    const setFacts = (line, list) => { const h = facts(list); if (line.dataset.html !== h) { line.innerHTML = h; line.dataset.html = h; } };
    const followEl = $(".mw-follow input", el), blurbEl = $(".sun-blurb", el), srcEl = $(".sun-src", el), wxEl = $(".mw-wx", el);
    const W = { n: kind, el, host };
    const st = { state: "loading", items: [], shownSol: null, family: null, follow: true, picked: null, key: null, wx: null, wxState: "idle", gen: 0 };
    let dead = false, lastStrip = "", lastFrame = "";
    // a strip thumbnail is asked for once it nears the strip's view (loading="lazy" fetches most of a long strip at once)
    const near = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.src = e.target.dataset.src; near.unobserve(e.target); } }, { root: strip, rootMargin: "0px 300px" });
    const cur = () => T0 + (pinned ?? host.time()) * 1000;   // the instant on screen, ms
    const view = () => (host.scene ? host.scene() : null);
    const idTip = rover ? "Mission sol and local mean solar time at the landing site (Mars24). Position: the last localization on NASA's MMGIS traverse, or the landing site before the first."
      : "Orbit: JPL Horizons −74 (MRO Navigation's reconstruction, a planning prediction past the latest fit), bundled with this page. Images: HiRISE products of the UTC day from the PDS Orbital Data Explorer.";
    const reEl = $(".mw-re", el), reTip = reEl.title, tip = (e, t) => { if (e.title !== t) e.title = t; };
    if (rover) { l1b.textContent = R.site; } else { l1b.textContent = "MRO"; l1s.textContent = "Mars Reconnaissance Orbiter · HiRISE"; l1s.classList.add("ui"); }
    const shown = () => (st.family ? st.items.filter(x => camFamily(x.inst) === st.family) : st.items);
    const timeOf = (x) => x.t;
    function current() {
      const list = shown();
      if (!st.follow && st.picked) { const p = list.find(x => x.id === st.picked); if (p) return p; }
      const c = cur();
      let best = null;
      for (const x of list) if (!best || Math.abs((timeOf(x) ?? -1e15) - c) < Math.abs((timeOf(best) ?? -1e15) - c)) best = x;
      return best;
    }
    const note = (title, detail, busy, retry) => `<div class="mw-note">${busy ? '<i class="sun-spin"></i>' : ""}<b>${esc(title)}</b>${detail ? `<span>${esc(detail)}</span>` : ""}${retry ? '<button class="mw-again">Ask again</button>' : ""}</div>`;
    /** What the window asks for at the moment on screen: the sol (a rover) or the UTC day (MRO). */
    const want = () => (rover ? (M.sol(kind, cur()) ?? "before") : utcDay(cur()));
    /** The rover's route, when it is due (js/mars.js loadTraverses) or, on ↻, at once. */
    const askRoute = (again = false) => { if (rover && M.sol(kind, cur()) != null) M.loadTraverses(SRC.json, { keys: [kind], again }); };
    async function load(again = false) {
      const key = want(), gen = ++st.gen;
      st.key = key; st.state = "loading"; st.items = []; st.shownSol = null; st.picked = null; st.follow = true; followEl.checked = true; st.partial = false; st.later = null;
      lastStrip = lastFrame = "";
      draw();
      if (rover) {
        if (key === "before") { st.state = "before"; draw(); return; }
        askRoute(again);
        if (kind === "curiosity" && (st.wxState === "idle" || again)) { st.wxState = "loading"; remsFeed(again).then((w) => { st.wx = w; st.wxState = "ready"; }, () => { st.wxState = "failed"; }).then(() => { if (!dead) draw(); }); }
        // the sol on screen, else the nearest earlier one with images (downlink lag, or a sol without imaging)
        for (let s = key; s >= Math.max(0, key - 6); s--) {
          let ims;
          try { ims = await roverImages(kind, s, again); } catch (e) { if (gen !== st.gen || dead) return; st.state = "failed"; draw(); return; }
          if (gen !== st.gen || dead) return;
          // Curiosity's feed lists a small copy of many frames as its own item (same camera, same instant): the strip uses
          // it, as Perseverance's feed gives a 320-px size of each, so the strip does not pull 1024-px frames
          const small = new Map(kind === "curiosity" ? ims.filter(x => x.thumb && x.t != null).map(x => [`${x.inst}|${x.t}`, x.small]) : []);
          const kept = ims.filter(x => !x.thumb).map(x => (small.has(`${x.inst}|${x.t}`) ? Object.assign({}, x, { small: small.get(`${x.inst}|${x.t}`) }) : x)).sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
          // a sol of which only the small copies are down (its full frames come later, or never): those
          st.onlyThumbs = !kept.length && ims.length > 0;
          if (st.onlyThumbs) kept.push(...ims.slice().sort((a, b) => (a.t ?? 0) - (b.t ?? 0)));
          if (kept.length) {
            st.items = kept; st.shownSol = s; st.state = "loaded"; st.partial = !!ims.partial;
            if (st.family && !kept.some(x => camFamily(x.inst) === st.family)) st.family = null;
            draw(); return;
          }
        }
        st.state = "empty"; draw();
      } else {
        { const sc = view(); if (sc && sc.marsHirise) sc.marsHirise(owner, null); }   // the last day's squares go while this one loads
        try { st.items = await hiriseDay(key, again); } catch (e) { if (gen !== st.gen || dead) return; st.state = "failed"; draw(); return; }
        if (gen !== st.gen || dead) return;
        // an empty day: "not released yet" only while ODE lists nothing after it
        st.later = st.items.length ? null : await hiriseLater(key);
        if (gen !== st.gen || dead) return;
        st.state = "loaded";
        const sc = view();
        if (sc && sc.marsHirise) sc.marsHirise(owner, st.items.filter(o => Number.isFinite(o.lat) && Number.isFinite(o.lon)).map(o => ({ lat: o.lat, lon: o.lon })));
        draw();
      }
    }
    function header() {
      const c = cur();
      if (rover) {
        const s = M.sol(kind, c);
        l1s.textContent = s == null ? "" : `Sol ${s} · ${M.lmst(kind, c)} LMST`;
        let place;
        if (s == null) place = "Before landing";
        else {
          const w = M.waypoint(kind, s), t = M.route(kind, "Its"), said = M.placeWords(kind, s);
          if (w) place = [`${Math.abs(w.lat).toFixed(4)}°${w.lat >= 0 ? "N" : "S"} ${w.lon.toFixed(4)}°E`, w.dist != null ? `${(w.dist / 1000).toFixed(2)} km driven` : null, w.landing ? "landing site" : said.where || `localized sol ${w.sol}`, said.edge, ...t.short];
          else place = t.short[0] || "Loading its route…";
        }
        setFacts(l2, Array.isArray(place) ? place : [place]);
      } else {
        const v = view(), m = v && v.mroInfo ? v.mroInfo(c) : null, day = utcDay(c);
        if (c < M.MRO_ARRIVED) setFacts(l2, ["MRO reached Mars on 2006-03-10"]);
        else if (m && m.info) setFacts(l2, [`${day} UT`, `${m.info.alt.toFixed(0)} km altitude`, m.info.period ? `period ${m.info.period.toFixed(0)} min` : null, `${m.info.incl.toFixed(1)}° to the equator`, m.info.said ? m.info.said.tag : null]);
        else setFacts(l2, [`${day} UT`, m && m.note && !/^Loading/.test(m.note) ? m.note : "loading the orbit…"]);
      }
    }
    function chips() {
      if (!chipsEl) return;
      const n = new Map();
      for (const x of st.items) { const f = camFamily(x.inst); n.set(f, (n.get(f) || 0) + 1); }
      const fams = CAM_ORDER.filter(f => n.has(f));
      chipsEl.hidden = !fams.length;
      const html = (fams.length > 1 ? `<button data-fam="" style="--tint:${tint}" title="Every camera's raw images of the sol">All<small>${st.items.length}</small></button>` : "") +
        fams.map(f => `<button data-fam="${f}" style="--tint:${tint}" title="${esc(camBlurb(f, kind))}">${camLabel(f, kind)}<small>${n.get(f)}</small></button>`).join("");
      if (chipsEl.dataset.html !== html) { chipsEl.innerHTML = html; chipsEl.dataset.html = html; }
      for (const b of chipsEl.children) b.setAttribute("aria-pressed", String((b.dataset.fam || null) === st.family));
    }
    function frameBody() {
      const c = cur(), s = rover ? M.sol(kind, c) : null;
      if (rover && st.state === "before") return note(`${R.name} had not landed yet`, `It landed on ${utcDay(R.landing)} UTC.`);
      if (st.state === "loading") return note(rover ? `Loading sol ${st.key}'s raw images…` : `Finding HiRISE images of ${st.key}…`, "", true);
      if (st.state === "failed") return rover ? note("Couldn't reach mars.nasa.gov", "Check the connection, then ask again.", false, true)
        : note("Couldn't reach the PDS Orbital Data Explorer", "oderest.rsl.wustl.edu did not answer. Check the connection, then ask again.", false, true);
      if (st.state === "empty") return note(`No raw images for sol ${s} or the six before it`, "New sols appear a day or two after downlink. A sol can also pass without imaging.");
      const x = current();
      if (!x) return rover ? note("No images from this camera", "")
        : st.later === false ? note(`No HiRISE images released for ${st.key} yet`, "HiRISE products reach the PDS weeks to months after they are taken.")
        : note("No HiRISE image is listed for this day.", "");
      const list = shown(), i = list.indexOf(x) + 1, url = rover ? x.large : (x.browse || x.thumb);
      const cap = [rover ? x.inst : x.id, x.t != null ? `${utcStamp(x.t)} UTC` : null, !rover && Number.isFinite(x.lat) ? `${Math.abs(x.lat).toFixed(2)}°${x.lat >= 0 ? "N" : "S"} ${x.lon.toFixed(2)}°E` : null];
      // the spinner lies under the picture until it is in (it shows after a moment, so a kept picture does not flash it)
      return `${url ? `<div class="mw-note mw-wait"><i class="sun-spin"></i><b>Loading the image from ${esc(new URL(url).host)}…</b></div><img src="${esc(url)}" alt="${esc(x.title || x.id)}" decoding="async">` : note("No browse image for this observation", "")}` +
        `<p class="mw-cap"><span class="mw-ct">${facts(cap)}</span>${x.page ? `<a href="${esc(x.page)}" target="_blank" rel="noopener noreferrer" title="${rover ? "Open this image at NASA" : "Open this observation at uahirise.org"}">${LINK}</a>` : ""}</p>` +
        `<p class="mw-idx">${i} / ${list.length}</p>`;
    }
    /** Draws the window. What had the keyboard's focus and was drawn anew hands it to its successor (the same camera, the
     *  frame on screen, the frame's own button), else to ↻: never to the page's body. */
    function draw() {
      if (dead) return;
      const at = document.activeElement, was = at && el.contains(at) ? at : null, zone = was && [chipsEl, strip, frame].find(z => z && z.contains(was)), fam = was && was.dataset.fam;
      paint();
      if (!was || was.isConnected) return;
      const next = (zone === chipsEl && [...chipsEl.children].find(b => b.dataset.fam === fam)) || (zone === strip && strip.querySelector('[aria-selected="true"]')) || (zone === frame && frame.querySelector("button, a")) || $(".mw-re", el);
      next.focus({ preventScroll: true });
    }
    function paint() {
      header(); chips();
      // the tooltips: what is held of the route and what is wrong with it; where MRO's orbit rests on a prediction
      if (rover) { const t = M.route(kind, "Its"); tip(idEl, idTip); tip(reEl, [t.trouble || t.about ? `${reTip}.` : reTip, t.trouble, t.about].filter(Boolean).join(" ")); }
      else { const v = view(), m = v && v.mroInfo ? v.mroInfo(cur()) : null; tip(idEl, [idTip, m && m.info && m.info.said && m.info.said.tip].filter(Boolean).join(" ")); }
      const fb = frameBody();
      if (fb !== lastFrame) {
        lastFrame = fb; frame.innerHTML = fb;
        const im = $("img", frame);
        if (im) {
          const wait = $(".mw-wait", frame);
          im.addEventListener("load", () => wait.remove(), { once: true });
          im.addEventListener("error", () => {
            if (!im.isConnected) return;
            wait.remove(); im.remove();
            frame.insertAdjacentHTML("afterbegin", `<div class="mw-note"><b>The image did not load</b><span>It comes from ${esc(new URL(im.src).host)}.</span><button class="mw-retry">Ask again</button></div>`);
          }, { once: true });
        }
      }
      // the strip: the day's frames, the one on screen outlined and kept in view
      const list = st.state === "loaded" ? shown() : [], x = list.length ? current() : null;
      const sk = `${st.gen}|${st.family}|${list.length}`;
      if (sk !== lastStrip) {
        lastStrip = sk; strip.dataset.sel = "";
        strip.innerHTML = list.map(it => {
          const th = rover ? it.small : (it.thumb || it.browse), capt = it.t != null ? utcHM(it.t) : rover ? camLabel(camFamily(it.inst), kind) : `${Math.abs(it.lat).toFixed(0)}°${it.lat >= 0 ? "N" : "S"}`;
          return `<button role="option" tabindex="-1" data-id="${esc(it.id)}" title="${esc(it.title || it.id)}"><span class="mw-th">${th ? `<img data-src="${esc(th)}" alt="" decoding="async">` : "<i>no image</i>"}</span><span class="mw-tc">${esc(capt)}</span></button>`;
        }).join("");
        strip.dataset.obs = "";
      }
      // the thumbnails are watched, and the strip moved to its frame, once the strip is laid out (a window opened under
      // the loading screen has no size yet; the ResizeObserver below draws again when it gets one)
      const laid = strip.clientWidth > 0;
      if (laid && strip.dataset.obs !== sk) {
        strip.dataset.obs = sk; near.disconnect();
        for (const im of strip.querySelectorAll("img[data-src]:not([src])")) near.observe(im);
      }
      let sel = null;
      for (const b of strip.children) { const on = !!x && b.dataset.id === x.id; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; if (on) sel = b; }
      if (sel && laid) center(sel);
      // the footer: what is shown, and where it came from
      if (rover) {
        let b = "Raw, uncalibrated images as the rover team posts them.";
        if (st.state === "loaded" && st.shownSol != null) {
          const s = M.sol(kind, cur()), capped = kind === "perseverance" && st.items.length >= 999 ? " (the feed's limit, so there may be more)" : "";
          // "yet" only within the six sols of the present that the window looks back over for the downlink lag
          const recent = s != null && (M.sol(kind, Date.now()) ?? -Infinity) - s <= 6;
          b = `${st.items.length} raw images of sol ${st.shownSol}${capped}, uncalibrated, as the rover team posts them.${st.onlyThumbs ? " Only their small copies are posted." : ""}${st.partial ? " Some of the sol's pages could not be loaded." : ""}` +
            `${st.shownSol !== s ? (recent ? ` Nothing posted yet for sol ${s}, so sol ${st.shownSol} is shown.` : ` No images on sol ${s}, so sol ${st.shownSol} is shown.`) : ""}`;
        }
        blurbEl.textContent = b;
        srcEl.textContent = `${(x && x.credit) || (kind === "perseverance" ? "NASA/JPL-Caltech" : "NASA/JPL-Caltech/MSSS")} · mars.nasa.gov`;
        if (wxEl) {
          const s = M.sol(kind, cur()), w = st.wx && s != null ? st.wx.get(s) : null;
          wxEl.classList.toggle("dim", !w);
          wxEl.title = w ? "Centro de Astrobiología's REMS outreach summary, intended for outreach only. The science data are at the PDS." : "";
          if (w) setFacts(wxEl, weatherFacts(w).map((f, i) => (i ? f : `REMS sol ${w.sol} (${w.day}): ${f}`)));
          else setFacts(wxEl, [s == null || st.wxState === "loading" || st.wxState === "idle" ? "" : st.wxState === "failed" ? "REMS: the weather feed could not be loaded" : `REMS: no report for sol ${s}. ${st.wx && st.wx.size ? `The outreach feed's reports run to sol ${Math.max(...st.wx.keys())}.` : ""}`]);
          wxEl.hidden = !wxEl.textContent;
        }
      } else {
        blurbEl.textContent = st.items.length ? `${st.items.length} HiRISE observations this UTC day. Their centers are the squares on the globe.` : "HiRISE: the 0.25–1.3 m/pixel camera. One observation is a strip a few km wide.";
        srcEl.textContent = "NASA/JPL/UArizona · PDS ODE";
      }
    }
    /** The strip moved so that thumbnail b is at its middle. A fresh strip and a far one are jumped to (a smooth run
     *  across the strip would ask for every thumbnail it passes). */
    function center(b) {
      if (b.dataset.id === strip.dataset.sel) return;
      const r = Math.max(0, b.offsetLeft - (strip.clientWidth - b.offsetWidth) / 2);
      const jump = !strip.dataset.sel || Math.abs(r - strip.scrollLeft) > strip.clientWidth || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      strip.dataset.sel = b.dataset.id;
      strip.scrollTo({ left: r, behavior: jump ? "auto" : "smooth" });
    }
    let resting = 0;                                         // the arrow keys' timer
    const pick = (b) => { clearTimeout(resting); st.picked = b.dataset.id; st.follow = false; followEl.checked = false; draw(); };
    // the strip is one Tab stop: the arrow keys, Home, End and the page keys move along it, and the picture follows once
    // they rest (a key held down passes many frames, and each full picture is a request)
    strip.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const all = [...strip.children], i = all.indexOf(e.target.closest("button")), page = all.length ? Math.max(1, Math.floor(strip.clientWidth / (all[0].offsetWidth + 5)) - 1) : 1;
      const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, PageDown: i + page, PageUp: i - page, Home: 0, End: all.length - 1 }[e.key];
      if (i < 0 || to === undefined) return;
      e.preventDefault();
      const b = all[clamp(to, 0, all.length - 1)];
      b.focus({ preventScroll: true }); center(b);
      clearTimeout(resting); resting = setTimeout(() => { if (!dead && b.isConnected) pick(b); }, 180);
    });
    // a thumbnail that does not come says so, in place of the browser's broken-image mark
    strip.addEventListener("error", (e) => { if (e.target.tagName === "IMG") e.target.replaceWith(Object.assign(document.createElement("i"), { textContent: "not loaded" })); }, true);
    el.addEventListener("click", (e) => {
      const b = e.target.closest(".mw-chips button");
      if (b) { st.family = b.dataset.fam ? (st.family === b.dataset.fam ? null : b.dataset.fam) : null; lastStrip = ""; draw(); return; }
      const t = e.target.closest(".mw-strip button");
      if (t) { pick(t); return; }
      if (e.target.closest(".mw-retry")) { lastFrame = ""; draw(); return; }
      if (e.target.closest(".mw-re, .mw-again")) {
        load(true);
      }
    });
    followEl.addEventListener("change", () => { st.follow = followEl.checked; if (st.follow) st.picked = null; draw(); });
    // a table or a route came in, or a route is due again: this window may be the only thing on screen that shows it
    const onTable = () => { if (!dead) { if (!el.hidden && !document.hidden) askRoute(); draw(); } };
    M.onChange(onTable);
    const sized = new ResizeObserver(() => { if (!dead) draw(); });
    sized.observe(strip);
    /** The view's time moved (or the window came back from the dock): a new sol or day loads; within it, the frame follows. */
    W.onTime = () => { if (pinned == null && want() !== st.key) load(); else { askRoute(); draw(); } };
    W.redraw = W.onTime;
    W.reload = () => load(true);
    W.destroy = () => { dead = true; clearTimeout(resting); near.disconnect(); sized.disconnect(); M.offChange(onTable); const sc = view(); if (sc && sc.marsHirise) sc.marsHirise(owner, null); };
    load();
    return W;
  }

  /** The app's View options (Helios's HSOViewOptions): a button at the figure's top right that names what is drawn and
   *  opens a panel — the field the lines are traced through (off, IGRF-14 alone, or with T89), which lines, and the
   *  boundaries. A click elsewhere closes it, a drag that turns the view does not; the choices are kept in this browser, but for the field model. */
  function viewOptions(host, scene) {
    const KEY = "helios-live-view", MODELS = ["off", "igrf", "t89"];
    // The Missions list (Helios's MissionsCard and HSOMission, 2026-11-23): each mission's orbits and icons on or off, in
    // every view, folded until opened and kept in this browser. A mission and not a spacecraft: the four MMS probes go
    // together, as do THEMIS A, D and E, the GOES satellites and the two Voyagers; the L1 monitors are listed one by one.
    // The app's order, headings and names, holding only the missions this page draws.
    const MISSIONS = [
      ["Near Earth", [["mms", "MMS"], ["themis", "THEMIS"], ["artemis", "ARTEMIS"], ["cluster", "Cluster"], ["goes", "GOES"], ["arase", "Arase"],
                      ["rbsp", "Van Allen Probes"], ["geotail", "Geotail"], ["tracers", "TRACERS"], ["sdo", "SDO"]]],
      ["L1", [["ace", "ACE"], ["wind", "Wind"], ["dscovr", "DSCOVR"], ["imap", "IMAP"], ["solar1", "SOLAR-1"]]],
      ["Heliosphere", [["psp", "Parker Solar Probe"], ["solo", "Solar Orbiter"], ...(window.Mercury ? [["bepi", "BepiColombo"]] : []), ["stereo", "STEREO"], ...(window.Jupiter ? [["juno", "Juno"]] : []), ["maven", "MAVEN"]]],
      ["At the planets", [...(window.Mars ? [["mro", "MRO"], ["tianwen1", "Tianwen-1"], ["perseverance", "Perseverance"], ["curiosity", "Curiosity"]] : []), ...(window.Mercury ? [["messenger", "MESSENGER"]] : [])]],
      ...(window.Heliosphere ? [["Interstellar", [["voyager", "Voyager"], ["newHorizons", "New Horizons"], ["pioneer", "Pioneer"]]]] : []),
    ];
    const OFFERED = MISSIONS.flatMap(([, ms]) => ms.map(([k]) => k));
    const hiddenOf = (raw) => (typeof raw === "string" ? raw.split(",").map(x => x.trim()).filter(x => OFFERED.includes(x)) : []);
    const hiddenSummary = (n) => (n === 0 ? "" : n === 1 ? "1 mission hidden" : `${n} missions hidden`);
    // Field lines are off at every opening of the page (user request, 2026-12-29). A model picked in this panel is for the open page: what an earlier visit
    // saved (`model`, `picked`) is not read. Until then a pick came back at the next visit.
    const st = { model: "off", lines: true, ref: false, mp: true, bs: true, lightDay: true, hpModel: true, bodies: true,
                 jBounds: true, jSheet: true, jTorus: true, jTubes: true, jOvals: true, jLines: true, belts: "off",
                 mBS: true, mMPB: true, mMaven: true, mMoons: true, hgMP: true, hgBS: true, hgEq: true, hgOrb: true, cityLights: true, hidden: "", mOpen: false,
                 aurora: "both", sky: "all", skyBlend: true, skyLight: true, skyCorrect: false, skySkipCloudy: false,
                 cme: true, cmeMode: "drag", cmeEarthOnly: false, cmeBands: true, cmeArrivals: true, cmePick: "",
                 corona: false, coronaLasco: true, coronaStereo: true, coronaKcor: true, coronaCcor: true, coronaPunch: true, coronaDiff: false, coronaFollow: true,
                 cmeMin: false, coronaMin: false, auroraMin: false, zoomThrough: true,
                 ground: "off", arrows: "field", groundMin: false, skyReports: true,         // GROUND: the magnetometers' card, and the sky at each camera from airport reports
                 weather: "off", wxLevel: "surface", wxColor: "wind", wxClouds: "model", wxPressure: false, weatherMin: false,   // WEATHER (js/weather-card.js): off at every opening of the page, but for an address that names it
                 nature: "off", natKinds: "quakes.volcanoes.storms.fires.ice.plates", natPlates: true, natureMin: false,   // NATURE (js/nature-card.js): the same. natPlates: the kinds kept in this browser were chosen with the plates among them
                 satellites: "off", satNames: true, satellitesMin: false };                          // SATELLITES (js/satellites-card.js): the same
    if (window.IonoCard) Object.assign(st, IonoCard.START);   // IONO (js/iono-card.js): the same
    Object.assign(st, { lensed: false, readings: true, auroraPick: "both", groundPick: "off", wxPick: "both", satPick: "named" });   // LENS (js/lens.js): what was last on in each
    const FLAGS = ["zoomThrough", "lines", "ref", "mp", "bs", "lightDay", "hpModel", "bodies", "jBounds", "jSheet", "jTorus", "jTubes", "jOvals", "jLines",
                   "mBS", "mMPB", "mMaven", "mMoons", "hgMP", "hgBS", "hgEq", "hgOrb", "cityLights", "skyBlend", "skyLight", "skyCorrect", "skySkipCloudy", "skyReports",
                   "cme", "cmeEarthOnly", "cmeBands", "cmeArrivals", "corona", "coronaLasco", "coronaStereo", "coronaKcor", "coronaCcor", "coronaPunch", "coronaDiff", "coronaFollow"];
    // the LEO view's Aurora card (Helios's AuroraMode): the oval, the sky images, both or neither; and the sky's line
    const BELTS = ["off", "electron", "proton"], AURORAS = ["off", "oval", "observed", "both"], SKIES = ["all", "white", "color", "red"], CME_MODES = ["drag", "constantSpeed"];
    // CMEs (DONKI): how the fronts are carried, and what the marks mean on each view, one item per sentence
    const CME_MODE_CAP = {
      drag: "Each front is slowed or picked up toward a 550 km/s solar wind (Vršnak et al. 2013). Where DONKI holds WSA–Enlil runs, the front meets the median of their Earth arrivals. That is skipped when most of the runs call the arrival a glancing blow. Two in three shocks DONKI linked to its CMEs from 2023 to 2026 came within 15 h of the drag model's time, and within 12 h of WSA–Enlil's.",
      constantSpeed: "Each front keeps the speed DONKI measured at 21.5 R☉. Two in three shocks DONKI linked to its CMEs from 2023 to 2026 came within 26 h of this time.",
    };
    const CME_MARKS = {
      sun: "Each shell is one CME's front: the cap of DONKI's cone fit, carried out from 21.5 R☉. It is a sketch, not a simulation. White: Earth is outside the cone. Amber: Earth is inside the cone when the front passes 1 AU. Pale amber: Earth is within 20° outside the cone, or a WSA–Enlil run brings the CME to Earth. In DONKI's records of 2023 to 2026, about two in three amber CMEs were linked to a shock at Earth, and about one in four pale amber ones. Bright dashes: the near half of the rim. Faint dots: the far half. The arrow runs from the Sun along the cone's axis to the front's nose. ⊙ and ⊗: the axis points toward or away from you. Thin lines ahead of and behind a shell: the front had it run early or late by the ± of its arrival time. Dotted rim: the cone 11° wider, the median difference between DONKI's own fits of one CME. CMEs not aimed at Earth are drawn lightly and not past 1.2 AU. Six fronts at most carry a label. Of the fits DONKI flags most accurate, the one submitted last is drawn. ⚠ source … off: the source region DONKI records is more than 45° from the fitted direction. WSA–Enlil is a simulation DONKI runs for some CMEs; its median Earth arrival was off by 10.6 h on average for 149 CMEs of 2023–2024.",
      l1: "Orange ring: a shock DONKI recorded at L1, at the craft that saw it, at the recorded time. DONKI records no shock orientation, so no plane is drawn. Dashed white ring at Earth: WSA–Enlil's predicted shock arrival for a CME. It is the median of the CME's runs, the time its shell on the Sun view is tied to. Marks are shown within ± 6 h of the scene.",
    };
    // Coronagraphs: what the discs are, one item per sentence (Helios's CoronagraphCard)
    const CORONA_ABOUT = "Each disc is one coronagraph's picture of the corona, hung on the plane through the Sun that faces the spacecraft that took it, at true scale. LASCO C2 and C3 look from L1. GOES-19's CCOR-1 looks from Earth orbit. SOLAR-1's CCOR-2 looks from L1. MLSO's K-Cor looks from Mauna Loa, in Hawaii, at the inner corona from 1.05 to 3 R☉. STEREO's COR1 and COR2 look from STEREO-A, and from STEREO-B until September 2014. Two viewpoints give two discs that cross. A CME shows in both. It lies somewhere along each observer's line of sight, not in the disc. Solid edge: seen from the observer's side. Dashed edge: seen from behind, mirrored. Each picture is the exposure nearest the time, within 3 h; the caption gives its time. Helioviewer renders all of them but CCOR's. CCOR's are NOAA SWPC's movie frames, which SWPC keeps for one day. STEREO-A's pictures run a few days behind. K-Cor observes only in Hawaii's daytime, in clear skies. Helioviewer's K-Cor archive also has gaps of weeks. The pictures are drawn as light: each one's sky, its own level at each distance from the Sun, is taken off, so the scene shows through. They are pictures, not brightness. PUNCH's wide field reaches 45° from the Sun. It is hung on the Thomson surface, the sphere through the Sun and Earth: a bowl with the Sun at the bottom and its rim 0.71 au out. PUNCH's pictures reach Helioviewer six to eight weeks late. With CMEs (DONKI) on, cones inside 21.5 R☉ are drawn dotted: DONKI's fitted speed carried inward, an extrapolation. The Sun is drawn at true size from 8× zoom. Solar Orbiter's SoloHI and Metis are not shown: Helioviewer cannot render SoloHI yet, and Metis is only in ESA's archive.";
    const CORONA_FOLLOW = "While the time bar plays, each coronagraph reads ahead of the playhead, one picture per frame of its cadence and no more often than one every 2 s: K-Cor 2 min, COR1 5 min, LASCO 12 min, COR2 and CCOR 15 min, PUNCH 32 min. Each disc shows the nearest frame that has arrived. Off: the discs wait until the time bar is still.";
    // what each SKY choice draws, one item per sentence (the buttons' tooltips)
    const SKY_CAP = {
      all: "Every white-light and color camera as one sky: TREx RGB and SMILE in color where they have a picture, THEMIS in white light everywhere else. Color cameras are drawn from hourly montage tiles, coarser up close than THEMIS's full frames. With only the light drawn, the colors are those of the light left after the dark sky is taken out.",
      white: "THEMIS white-light cameras. Full frames for a past time at rest. Hourly montage tiles while playing and in real time. One asinh stretch for every camera.",
      color: "TREx RGB and SMILE color cameras, from UCalgary's hourly montage tiles. With only the light drawn, the colors are those of the light left after the dark sky is taken out.",
      red: "REGO 630.0 nm cameras. Full frames for a past time at rest, in rayleighs where a calibration exists. Hourly montage tiles while playing and in real time.",
    };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      for (const k of FLAGS) if (typeof saved[k] === typeof st[k]) st[k] = saved[k];
      if (BELTS.includes(saved.belts)) st.belts = saved.belts;
      if (AURORAS.includes(saved.aurora)) st.aurora = saved.aurora;
      else if (saved.sky === "off") st.aurora = "oval";     // saved before the Aurora card: sky images off, the oval always drawn
      // (a save from before "All", 2026-12-21, has no skyLight: its "white" was the default then, not a choice)
      if (SKIES.includes(saved.sky) && !(saved.sky === "white" && saved.skyLight === undefined)) st.sky = saved.sky;
      if (CME_MODES.includes(saved.cmeMode)) st.cmeMode = saved.cmeMode;
      if (typeof saved.cmePick === "string" && saved.cmePick.length < 80) st.cmePick = saved.cmePick;
      // a name this page does not know is dropped, not kept: it must not hide something there is no switch for
      st.hidden = hiddenOf(saved.hidden).join(",");
      if (typeof saved.mOpen === "boolean") st.mOpen = saved.mOpen;
      for (const k of ["cmeMin", "coronaMin", "auroraMin", "groundMin", "weatherMin", "natureMin", "wxPressure", "satNames", "satellitesMin"]) if (typeof saved[k] === "boolean") st[k] = saved[k];
      if (saved.ground === "mag") st.ground = "mag";       // GROUND
      if (saved.arrows === "current") st.arrows = "current";
      if (window.NatureCard && typeof saved.natKinds === "string") st.natKinds = NatureCard.kept(saved);   // NATURE
      if (window.WeatherLayer && saved.wxOwn && typeof saved.wxOwn === "object") { WeatherLayer.setOwn(saved.wxOwn); st.wxOwn = saved.wxOwn; }   // WEATHER
      if (window.WeatherLayer) for (const [k, list] of [["wxLevel", WeatherLayer.LEVELS.map(l => l.key)], ["wxColor", WeatherLayer.COLORS], ["wxClouds", ["model", "satellite"]]]) if (list.includes(saved[k])) st[k] = saved[k];   // WEATHER
      if (window.IonoCard) IonoCard.restore(saved, st);    // IONO
      if (AURORAS.includes(saved.auroraPick) && saved.auroraPick !== "off") st.auroraPick = saved.auroraPick;   // LENS: an aurora that a lens had put away is back at the next opening
      if (saved.groundPick === "mag") st.groundPick = "mag";
      if (saved.lensed === true) { st.aurora = st.auroraPick; st.ground = st.groundPick; }
    } catch (e) { /* the defaults */ }
    // LENS: the one the address names first, then the layers' own words over it. The button Lens and the cards by lens are the present's (js/now-globe.js)
    const lensed = !!window.Lens && LIVE && !!SRC.now && !!window.NOW_GLOBE && !!scene.weather, asked = window.Lens && scene.weather ? Lens.fromLink(location.search) : null, SEARCH = asked ? Lens.search(location.search) : location.search;
    if (window.Lens) Lens.keep(st);
    if (asked) Object.assign(st, lensed ? Lens.set(asked, st) : Lens.beside(asked, st));   // (a moment of the past has no lenses to bring the aurora back with: there a lens is its layer, beside the aurora)
    if (scene.weather) Object.assign(st, WeatherCard.fromLink(SEARCH));
    if (scene.nature) Object.assign(st, NatureCard.fromLink(SEARCH));   // NATURE
    const natHere = !!scene.nature && (st.nature !== "off" || T0 > Date.now() - 36 * 3600e3);   // (they are events of now: a moment opened from the past has no switch for them, but for an address that names them)
    { const a = scene.iono && IonoCard.fromLink(SEARCH); if (a) Object.assign(st, a, { weather: "off" }); }   // IONO: each of the two colors the whole globe, so only one is on
    if (scene.satellites) Object.assign(st, SatellitesCard.fromLink(SEARCH));   // SATELLITES
    const satsHere = !!scene.satellites && (st.satellites !== "off" || Math.abs(T0 - Date.now()) < SatellitesLayer.REACH);   // (a moment more than a week from today has none to draw: no card then, but for an address that names them)
    const skySeg = `<span class="hv-seg four" role="group" aria-label="The all-sky images drawn">${SKIES.map(k => `<button data-sky="${k}" title="${SKY_CAP[k]}">${{ all: "All", white: "White light", color: "Color", red: "Red line" }[k]}</button>`).join("")}</span>`;
    // the switches of the layers in the panel of a phone, where the cards have no room (css/now-globe.css). At the present they come first: the settings of what is drawn, before all else in View
    const phoneRows = `${LIVE && window.NOW_GLOBE && scene.ground ? `<div class="hv-grp hv-phone" data-for="leo"><div class="hv-part" data-part="aurora"><p class="hv-h">Sky images</p>${skySeg}</div>
        <div class="hv-part" data-part="ground"><p class="hv-h">Magnetometers</p><div class="hv-seg two" role="group" aria-label="Magnetometers"><button data-ground="off">Off</button><button data-ground="mag">On</button></div><p class="hv-cap hv-mag-cap"></p></div>${[["weather", scene.weather && WeatherCard.phone], ["nature", natHere && NatureCard.phone], ["satellites", scene.satellites && SatellitesCard.phone]].map(([k, rows]) => (rows ? `<div class="hv-part" data-part="${k}">${rows}</div>` : "")).join("")}</div>` : ""}${scene.iono ? IonoCard.phone : ""}`;
    // LENS: on the present's globe this button is "Lens", and its panel has the lenses first, then the sides of the globe, more layers, and the globe's own switches behind one line. In the other
    // views, and at a moment of the past, it is View. css/now-globe.css, "one button, Lens", shows the one or the other, and js/now-globe.js, settle, gives it its place
    const one = () => lensed && rungNow === "leo";
    const box = document.createElement("div");
    box.className = "hso-view";
    box.innerHTML = `<button class="hv-btn" aria-expanded="false" title="What the view draws: missions, field lines and boundaries"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 14 5.4 8 8.6 2 5.4zM2.6 8.3 8 11.2l5.4-2.9M2.6 11 8 13.9l5.4-2.9"/></svg>${lensed ? `<span class="hv-word">View</span><span class="hv-lens"><i>Lens</i><b></b></span>` : "View"}<span class="hv-dots" aria-hidden="true"></span><svg class="hv-ch" viewBox="0 0 10 10" aria-hidden="true"><path d="M2.5 3.8 5 6.3l2.5-2.5"/></svg></button>
      <div class="hv-panel" hidden>${LIVE && window.NOW_GLOBE ? `<div class="np-h np-one hv-top"><b>View</b><button type="button" class="np-fold" aria-label="Close">×</button></div>${lensed ? `<div class="hv-grp hv-pick" data-for="leo"><div class="hv-lenses" role="group" aria-label="Lens: what the globe shows">${Lens.html}</div></div>` : ""}<div class="hv-first">${phoneRows}</div>` : ""}
        ${lensed ? `<div class="hv-grp hv-look" data-for="leo"><span class="ac-lbl">Look at</span></div><div class="hv-grp hv-also" data-for="leo">${Lens.also}</div><div class="hv-grp hv-phone hv-beside" data-for="leo"></div><div class="hv-grp hv-globe" data-for="leo"><button type="button" class="hv-mh" aria-expanded="false"><span>More for the globe</span><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 2 6.5 5 3.5 8"/></svg></button></div>` : ""}
        <div class="hv-rest">
        <div class="hv-miss">
        <button class="hv-mh" type="button" aria-expanded="false" title="Choose which missions' orbits and icons are drawn"><span class="hv-h">Missions</span><span class="hv-ms"></span><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 2 6.5 5 3.5 8"/></svg></button>
        <div class="hv-ml" hidden>
        <p class="hv-mb"><button type="button" data-mall="show">Show all</button><button type="button" data-mall="hide">Hide all</button></p>
        <div class="hv-mlist"></div>
        <p class="hv-note">The list holds the missions this view draws at this moment. A mission that is off has no icon, orbit or field line in any view. Its data windows stay as they are.</p>
        </div>
        </div>
        <div class="hv-grp" data-for="earth">
        <p class="hv-h">Field lines</p>
        <div class="hv-seg" role="group" aria-label="The field the lines are traced through"><button data-model="off">Off</button><button data-model="igrf">IGRF</button><button data-model="t89">T89</button></div>
        <p class="hv-cap hv-model-cap"></p>
        <label class="hv-row"><input type="checkbox" data-view="lines"><span>Through each spacecraft<small>Craft inside the magnetopause, on the Magnetosphere view; their footpoints on the LEO globe</small></span></label>
        <div class="hv-noleo"><label class="hv-row"><input type="checkbox" data-view="ref"><span>Noon–midnight reference lines<small>62–82° magnetic latitude</small></span></label>
        <p class="hv-key"><i class="k ln"></i>closed<i class="k ln dash"></i><span class="hv-past">open</span><i class="k ln dot"></i>past Shue's (1998) magnetopause</p>
        <p class="hv-h">Boundaries</p>
        <label class="hv-row"><input type="checkbox" data-view="mp"><span>Magnetopause<small>Lin et al. 2010, Petrinec &amp; Russell 1996 tail</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="bs"><span>Bow shock<small>Jelínek et al. 2012</small></span></label>
        <p class="hv-h">Radiation belts</p>
        <div class="hv-seg" role="group" aria-label="The radiation belts drawn"><button data-belts="off">Off</button><button data-belts="electron">Electrons</button><button data-belts="proton">Protons</button></div>
        <p class="hv-cap hv-belt-cap"></p></div>
        <p class="hv-note">Helios, the Mac app, also traces through T01.</p>
        </div>
        ${LIVE ? `<div class="hv-grp" data-for="leo"><p class="hv-h">Globe</p><label class="hv-row"><input type="checkbox" data-view="cityLights"><span>City lights<small>NASA's Black Marble 2016, a composite. Not of this moment.</small></span></label><p class="hv-note">${lensed ? "Each layer that is on has its own panel at the lower right of this view." : `The oval and the sky images have their own panel, Aurora, at the lower right of this view.${scene.ground ? " So do the magnetometers, under Ground." : ""}`}</p></div>` : ""}
        ${LIVE && window.NOW_GLOBE ? "" : phoneRows}
        ${LIVE && (window.CME || window.CORONA) ? `<div class="hv-grp" data-for="sunside"><p class="hv-note hv-side-note"></p></div>` : ""}
        ${window.Heliosphere ? `<div class="hv-grp" data-for="interstellar"><p class="hv-h">Interstellar</p>
        <label class="hv-row"><input type="checkbox" data-view="lightDay"><span>One light-day marker<small>A sphere around Earth, 173.14 AU in radius</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="hpModel"><span>Heliosphere model<small>Parker's Rankine heliopause and a spherical termination shock</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="bodies"><span>Small bodies and interstellar objects<small>Pluto, Eris, Makemake, Haumea, Sedna, Arrokoth, 1I, 2I and 3I. The Kuiper belt is drawn as a band from 30 to 50 AU.</small></span></label>
        <p class="hv-note"><i class="hv-k k-ill"></i>Both surfaces are schematic. The heliopause is set to pass through Voyager 1's crossing. The termination shock is a sphere at the mean of the two crossing distances.</p></div>` : ""}
        ${window.Jupiter ? `<div class="hv-grp" data-for="jupiter"><p class="hv-h">Jupiter</p>
        <label class="hv-row"><input type="checkbox" data-view="jBounds"><span>Magnetopause and bow shock<small>Joy et al. 2002</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="jSheet"><span>Current sheet<small>Khurana &amp; Schwarzl 2005</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="jTorus"><span>Io plasma torus<small>On the centrifugal equator</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="jTubes"><span>Moon flux tubes and Alfvén wings<small>Through JRM33 with Con2020, to the footprints</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="jOvals"><span>Moon footprint ovals<small>Where each moon's footprint can fall</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="jLines"><span>Magnetodisc field lines<small>From 8, 15 and 25 Jupiter radii</small></span></label></div>` : ""}
        ${window.Mars ? `<div class="hv-grp" data-for="mars"><p class="hv-h">Mars</p>
        <label class="hv-row"><input type="checkbox" data-view="mBS"><span>Bow shock<small>Gruesbeck et al. 2018 by default, a 3-D fit to MAVEN's crossings. The Mars card picks another fit.</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="mMPB"><span>Magnetic pileup boundary<small>Trotignon et al. 2006 by default</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="mMaven"><span>MAVEN's orbit<small>Its measured path over one orbit, in MSO, from SPICE positions on CDAWeb</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="mMoons"><span>Phobos and Deimos<small>Positions from JPL Horizons, bundled with the page</small></span></label></div>` : ""}
        ${window.Mercury ? `<div class="hv-grp" data-for="mercury"><p class="hv-h">Mercury</p>
        <label class="hv-row"><input type="checkbox" data-view="hgMP"><span>Magnetopause<small>KT14 (Korth et al. 2015) by default. The Mercury card picks another fit.</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="hgBS"><span>Bow shock<small>Winslow et al. 2013</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="hgEq"><span>Magnetic equator<small>11.3° north, under the offset dipole</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="hgOrb"><span>Spacecraft orbits<small>MESSENGER's measured path and BepiColombo's orbit</small></span></label></div>` : ""}
        ${window.ZoomThrough ? `<div class="hv-nav"><label class="hv-row"><input type="checkbox" data-view="zoomThrough"><span>Zoom through to the next view<small>A view stops at the end of its zoom range. Zoom on from there for the next: LEO, Magnetosphere, Moon, L1, Sun, Interstellar. The Sun view also leads to Mercury, Mars and Jupiter.</small></span></label></div>` : ""}
        <div class="hv-kinds"><p><i class="hv-k k-data"></i><span><b>Archive data.</b> Orbits, data windows, the solar wind and sky images, from the public archives.</span></p><p><i class="hv-k k-model"></i><span><b>Models.</b> Boundaries, field lines, belts and the oval. A spacecraft's region is the model's answer, not a measurement.</span></p><p><i class="hv-k k-ill"></i><span><b>Schematic.</b> The Interstellar view's heliopause and termination shock. Spacecraft icons are not to scale.</span></p></div>${lensed ? `<p class="hv-mb hv-none"><button type="button" data-lens="none">The globe alone, without a layer</button></p>` : ""}
        </div>
      </div>`;
    host.appendChild(box);
    // The Sun and L1 views' own controls (2026-12-18, user request): CMEs and coronagraphs each have a small card at
    // the lower right of the view, with Off and On in its title line, where the View panel held them as two long
    // groups. Off, a card is its title and one sentence. On, it shows the main choices, and the rest is under More.
    // The LEO view's Aurora card (2026-12-19, Helios's AuroraLegend): Off, Oval, Observed or Both in its title line;
    // the sky's line, its scale and switches; the stations' key, which the LEO view drew on the figure before; the credits.
    const side = LIVE ? document.createElement("div") : null;
    if (side) {
      side.className = "hso-side"; side.hidden = true;
      const head = (key, title, by, label) => `<p class="hs-h"><b>${title}${by ? `<em>${by}</em>` : ""}</b>` +
        `<span class="hv-seg two hs-onoff" role="group" aria-label="${label}"><button data-on="${key}" data-val="0">Off</button><button data-on="${key}" data-val="1">On</button></span>` +
        `<button class="hs-min" type="button" data-min="${key}Min"></button></p>`;
      const AURORA_TIP = { off: "No oval and no sky images.", oval: "The auroral oval of Starkov (1994), a statistical model.",
                           observed: "The all-sky cameras' pictures, laid on the ground.", both: "The oval over the sky images." };
      const BLEND_TIP = "On: where two cameras meet, their images are mixed over about 100 km. Each camera also fades out over the last 50 km before the edge of its view. Off: each spot is drawn by the camera that sees it at the highest elevation, as in UCalgary's mosaics. The seams are then sharp.";
      const CORRECT_TIP = "Off by default, as in the University of Calgary's, SPEDAS's and asilib's tools. On: each pixel is divided by how much brighter a uniform emitting layer looks at that elevation. That factor is the van Rhijn path-length gain, times atmospheric extinction, times the THEMIS lens falloff measured by Harris et al. (2008). It evens out airglow and diffuse aurora toward the horizon. It is not right for a discrete arc, which is not a uniform layer.";
      const LIGHT_TIP = "Each camera's dark sky, moonlight and town lights are taken out. What is left is drawn as light on the globe. Some aurora that stands still can go with them. The whole pictures show it. More under About the data.";
      const SKIP_TIP = "While the timeline plays, cameras UCalgary's classifier calls cloudy are not fetched, so clear cameras get the requests. At rest every camera is drawn.";
      const OVAL_TIP = "A model. The statistical auroral oval of Starkov (1994): its poleward and equatorward edges, and dashed the edge of the diffuse aurora, from the coefficients in Sigernes et al. (2011). It is placed on IGRF-14's dipole, which stands in for corrected geomagnetic coordinates. That is a few degrees off at auroral latitudes. Its size follows AL, the mean over the hour around the minute on show, or Kp where OMNI has no AL.";
      const aurora = `<section class="hs-card hs-aurora" data-for="aurora" data-key="aurora" aria-label="Aurora: the oval and the sky images">
        <p class="hs-h"><b>Aurora</b><span class="hv-seg hs-four" role="group" aria-label="What is drawn of the aurora">${AURORAS.map(k => `<button data-aurora="${k}" title="${AURORA_TIP[k]}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</span>` +
        `<button class="hs-min" type="button" data-min="auroraMin"></button></p>
        <div class="hs-body">
        <p class="ac-off">No oval and no sky images are drawn.</p>
        <div class="ac-skyrow"><span class="ac-lbl">Sky</span>${skySeg}</div>
        <p class="ac-oval" title="${OVAL_TIP}"><i class="ac-band"></i><span></span></p>
        <p class="ac-dif" title="${OVAL_TIP}"><i></i><span>edge of the diffuse aurora</span></p>
        <div class="ac-obs">
        <p class="ac-scale"><span class="ac-k">sky</span><i class="ac-ramp"></i><span class="ac-scale-t"></span></p>
        <label class="hv-row" title="${CORRECT_TIP}"><input type="checkbox" data-view="skyCorrect"><span>Correct brightness for viewing angle</span></label>
        <label class="hv-row" title="${LIGHT_TIP}"><input type="checkbox" data-view="skyLight"><span>Only the light, without the dark sky</span></label>
        <label class="hv-row" title="${BLEND_TIP}"><input type="checkbox" data-view="skyBlend"><span>Blend seams between cameras</span></label>
        <label class="hv-row" title="${SKIP_TIP}"><input type="checkbox" data-view="skySkipCloudy"><span>Skip cloudy cameras while playing</span></label>
        <p class="ac-cap ac-sky-t"></p>
        <p class="ac-cap ac-cond-t"></p>
        </div>
        <div class="ac-st">
        <p class="ac-sub">All-sky imagers</p>
        <p class="ac-marks"><span><i class="ac-mk on"></i>image shown</span><span><i class="ac-mk off"></i>no image shown</span></p>
        <p class="ac-nets"></p>${scene.ground ? GroundCard.skyHtml() : ""}
        <p class="ac-cap ac-status"></p>
        <p class="ac-cap ac-feet"></p>
        <p class="ac-hint"></p>
        <details class="hv-more ac-list" hidden><summary></summary><div role="group" aria-label="Stations: each opens its keogram"></div></details>
        </div>
        <p class="ac-credit"></p>
        <p class="ac-links">University of Calgary · <a href="${window.Keogram ? Keogram.HOME : "https://data.phys.ucalgary.ca/"}" target="_blank" rel="noopener">data.phys.ucalgary.ca</a> · <a href="https://aurorax.space/realtimeViewer" target="_blank" rel="noopener">real-time mosaics</a></p>
        </div></section>`;
      side.innerHTML = (window.CME ? `<section class="hs-card" data-for="cme" data-key="cme" aria-label="CMEs from DONKI">
        ${head("cme", "CMEs", "DONKI", "CME fronts and shocks")}
        <p class="hs-off">Coronal mass ejections from NASA CCMC's DONKI catalog. The Sun view draws each CME's front. The L1 view marks the shocks recorded at L1.</p>
        <div class="hs-body">
        <div class="hv-cme-sun">
        <div class="hv-seg two" role="group" aria-label="Which CMEs are drawn"><button data-on="cmeEarthOnly" data-val="0" title="Every CME in the catalog near this time">All CMEs</button><button data-on="cmeEarthOnly" data-val="1" title="Only the CMEs with Earth inside their cone, within 20° outside it, or brought to Earth by a WSA–Enlil run">Earth-directed</button></div>
        </div>
        <p class="hv-cme-status"></p>
        <p class="hv-cme-src">Catalog: <a href="https://ccmc.gsfc.nasa.gov/tools/DONKI/" target="_blank" rel="noopener">DONKI, at NASA CCMC</a></p>
        <ol class="cme-list" aria-label="The CMEs drawn, by their numbers on the view" hidden></ol>
        <details class="hv-more"><summary>More</summary>
        <div class="hv-cme-sun"><p class="hv-sub">Carry fronts by</p>
        <div class="hv-seg two" role="group" aria-label="How the fronts are carried"><button data-cmemode="drag">Drag model</button><button data-cmemode="constantSpeed">Constant speed</button></div>
        <p class="hv-cap hv-cme-cap"></p>
        <label class="hv-row"><input type="checkbox" data-view="cmeBands"><span>Uncertainty bands<small>Where the front would be had it run early or late. Shells aimed at or near Earth only.</small></span></label>
        <label class="hv-row"><input type="checkbox" data-view="cmeArrivals"><span>Arrivals at other spacecraft (WSA–Enlil)<small>A dashed ring where a run says a CME reaches a spacecraft or Mars. Shown from 36 h before to 6 h after.</small></span></label></div>
        <p class="hv-sub">What the marks mean</p><p class="hv-cme-marks"></p></details>
        </div></section>` : "") + (window.CORONA ? `<section class="hs-card" data-for="corona" data-key="corona" aria-label="Coronagraph pictures">
        ${head("corona", "Coronagraphs", "", "Coronagraph pictures")}
        <p class="hs-off">White-light pictures of the corona, hung around the Sun where each spacecraft saw them. Off, nothing is read or drawn.</p>
        <div class="hs-body hv-corona-opts">
        <div class="hs-chips" role="group" aria-label="The coronagraphs drawn">
        <button data-flip="coronaLasco" title="SOHO LASCO C2 and C3. From L1, since 1997.">LASCO</button>
        <button data-flip="coronaStereo" title="STEREO COR1 and COR2. A second viewpoint: STEREO-A, and STEREO-B until September 2014.">STEREO</button>
        <button data-flip="coronaKcor" title="MLSO K-Cor. The inner corona, from Hawaii. Daytime, in clear skies.">K-Cor</button>
        <button data-flip="coronaCcor" title="NOAA CCOR-1 and CCOR-2. From Earth orbit and from L1. The last day only.">CCOR</button>
        <button data-flip="coronaPunch" title="PUNCH wide field. To 45° from the Sun, on the Thomson surface. From June 2025, six to eight weeks late.">PUNCH</button></div>
        <label class="hv-row"><input type="checkbox" data-view="coronaDiff"><span>Running difference<small>Only what brightened since an earlier frame. Each picture names that frame's time.</small></span></label>
        <p class="hv-mb"><button type="button" data-corona-frame title="Go to a view of the corona: 10× in on the Sun, from 30° ahead of Earth and 25° above the ecliptic">Frame the corona</button><button type="button" data-corona-window title="The same pictures flat, side by side, in a window">Open as pictures</button></p>
        <p class="hv-corona-status"></p>
        <details class="hv-more"><summary>More</summary>
        <label class="hv-row"><input type="checkbox" data-view="coronaFollow"><span>Follow the time bar while it plays<small>${CORONA_FOLLOW}</small></span></label>
        <p class="hv-sub">What the discs are</p><p>${CORONA_ABOUT}</p></details>
        </div></section>` : "") + (natHere ? NatureCard.html : "") + (scene.satellites ? SatellitesCard.html : "") + (scene.weather ? WeatherCard.html : "") + (scene.iono ? IonoCard.html : "") + (scene.ground ? GroundCard.html : "") + aurora;
      host.appendChild(side);
      side.addEventListener("pointerdown", (e) => e.stopPropagation());
    }
    const btn = box.querySelector(".hv-btn"), panel = box.querySelector(".hv-panel");
    const each = (sel, fn) => { box.querySelectorAll(sel).forEach(fn); if (side) side.querySelectorAll(sel).forEach(fn); };
    // What each layer is (2026-12-17): archive data (a filled dot) or a model (a ring). The mark's shape says which,
    // and the key at the foot of the panel names the two. A layer that is neither (a marker, a blend) has no mark.
    {
      const mark = (k) => `<i class="hv-k k-${k}" title="${k === "data" ? "Archive data" : "A model"}"></i>`;
      const HEADS = { "Missions": "data", "Sky images": "data", "Magnetometers": "data", "Weather": "model", "Earth events": "data", "Ionosphere": "model", "Satellites": "model", "Field lines": "model", "Boundaries": "model", "Radiation belts": "model" };
      const ROWS = { lines: "model", ref: "model", mp: "model", bs: "model", hpModel: "model", bodies: "data",
                     jBounds: "model", jSheet: "model", jTorus: "model", jTubes: "model", jOvals: "model", jLines: "model",
                     mBS: "model", mMPB: "model", mMaven: "data", mMoons: "data", hgMP: "model", hgBS: "model", hgEq: "model", hgOrb: "data" };
      each(".hv-h", (el) => { const k = HEADS[el.textContent]; if (k) el.insertAdjacentHTML("beforeend", mark(k)); });
      each(".hv-row input[data-view]", (el) => { const k = ROWS[el.dataset.view], to = el.nextElementSibling && el.nextElementSibling.querySelector("small"); if (k && to) to.insertAdjacentHTML("afterbegin", mark(k)); });
    }
    // The panel lists only what the view on screen draws: the Earth views' field lines and boundaries, or the Mars,
    // Jupiter or Interstellar view's own layers (every group was listed on every view, and the panel ran off the screen).
    let group = "earth", rungNow = "mag";
    const groupOf = (r) => (r === "jupiter" || r === "interstellar" || r === "mars" || r === "mercury" ? r : r === "sun" ? "none" : "earth");
    // tucked: the cards are folded to their titles; shown: the ones opened since, each by its own +
    let tucked = false, tuckedOn = null, shown = new Set();
    const shownOnLEO = new Set();
    const openCard = (key) => { if (tucked || rungNow === "leo") shown.add(key); st[`${key}Min`] = false; };
    /** Whether a card is folded to its title. On the globe of a past moment, which lists every layer, one that is off is too, until its + is pressed: six open cards had no room there. */
    const isFolded = (key, on) => (tucked ? !shown.has(key) : !!st[`${key}Min`] || (rungNow === "leo" && !on && !shown.has(key)));
    const isOn = (key) => key === "aurora" || (["ground", "weather", "nature", "iono", "satellites"].includes(key) ? st[key] !== "off" : !!st[key]);   // (the Aurora card is never "off": with Off it keeps the stations' key, which the view still draws)
    // LENS: at the present the column holds the cards of the lens last picked, and of each layer that is or was on since, so that no card goes away under the pointer. Elsewhere it holds them all
    const there = new Set(), fits = (k) => !lensed || there.has(k);
    const cardsOf = (r) => ({ cme: !!window.CME && (r === "sun" || r === "l1"), corona: !!window.CORONA && r === "sun", aurora: r === "leo" && fits("aurora"), ground: r === "leo" && !!scene.ground && fits("ground"), weather: r === "leo" && !!scene.weather && fits("weather"), nature: r === "leo" && natHere && fits("nature"), iono: r === "leo" && !!scene.iono && fits("iono"), satellites: r === "leo" && satsHere && fits("satellites") });
    /** The lens that leads: the one picked last, as long as it is on; else the first that is. */
    let led = null;
    const leader = () => {
      const on = Lens.layers(st), leads = (k) => (k === "space" ? st.readings : k === "aurora" ? on.aurora && !st.readings : on[k] || (k === "events" && st.nature === "on"));
      if (!leads(led)) led = (Lens.LENSES.find(l => leads(l.key)) || {}).key || null;
      return led;
    };
    /** Which cards stand in the column, and which rows in the View panel of a phone. */
    const syncCards = () => {
      if (!lensed) return;
      for (const [k, on] of Object.entries(Lens.layers(st))) if (on) for (const c of k === "magnetometers" ? ["ground"] : k === "aurora" ? ["aurora"] : Lens.CARDS[k]) there.add(c);
      each(".hv-part", el => { el.hidden = !there.has(el.dataset.part) || (one() && el.dataset.part === "ground" && st.ground !== "mag"); });
      each(".io-rows", el => { el.hidden = rungNow !== "leo" || !there.has("iono"); });
      // the settings of the lens first, those of the layers beside it under "Also show"
      const first = box.querySelector(".hv-first"), beside = box.querySelector(".hv-beside"), own = first.querySelector(".hv-phone"), lead = leader();
      for (const el of box.querySelectorAll(".hv-part, .io-rows")) {
        const k = el.dataset.part || "iono", at = one() && !(Lens.CARDS[lead] || []).includes(k) ? beside : k === "iono" ? first : own;
        if (el.parentNode !== at) at.append(el);
      }
      if (rungNow !== "leo") return;
      const cards = cardsOf("leo"); each(".hs-card", c => { c.hidden = !cards[c.dataset.for]; });
      if (side) side.hidden = !Object.values(cards).some(Boolean);
    };
    // (the Aurora card starts folded to its title where the window is too narrow for the globe and the card side by side; once opened, it stays.
    // On a tablet and a phone the other views' cards start folded too: open, they cover the figure)
    const NARROW = 1100;
    const showGroup = (r) => {
      if (lensed && (r === "leo") !== (rungNow === "leo")) shut();   // (Lens and View: one button, two panels)
      if (tuckedOn !== r) { tucked = host.clientWidth > 0 && (r === "leo" ? !!window.NOW_GLOBE || host.clientWidth < NARROW : host.clientWidth < 900 || host.clientHeight < 480); tuckedOn = r; shown = r === "leo" ? shownOnLEO : new Set(); }
      group = groupOf(r); rungNow = r;
      let any = false;
      // the LEO view also lists its sky images, under the Earth views' groups; the Sun and L1 views list the CMEs
      const cards = cardsOf(r);
      each(".hv-grp", g => { g.hidden = !(g.dataset.for === group || (g.dataset.for === "leo" && r === "leo") || (g.dataset.for === "sunside" && (cards.cme || cards.corona))); any = any || !g.hidden; });
      each(".hs-card", c => { c.hidden = !cards[c.dataset.for]; });
      // the LEO view draws the footpoints and the oval only: the reference lines, boundaries and belts are not listed there
      each(".hv-noleo", el => { el.hidden = r === "leo"; });
      if (side) side.hidden = !Object.values(cards).some(Boolean);
      // off the Sun view the figure draws its IMF clock and Formation insets in that corner: the cards sit above them
      // (the LEO view draws neither); the Aurora card is wider, for its four choices
      if (side) { side.classList.toggle("lift", r !== "sun" && r !== "leo"); side.classList.toggle("leo", r === "leo"); }
      each(".hv-side-note", n => { n.textContent = `${cards.cme && cards.corona ? "CMEs and coronagraphs have their own panels" : "CMEs have their own panel"} at the lower right of this view.`; });
      each(".hv-cme-sun", el => { el.hidden = r !== "sun"; });
      each(".hv-cme-marks", el => { el.textContent = CME_MARKS[r === "sun" ? "sun" : "l1"]; });
      box.querySelector(".hv-miss").classList.toggle("solo", !any);     // the Sun view: the Missions list alone, no rule under it
    };
    window.addEventListener("hso-rung", (e) => { showGroup(e.detail); sync(); });
    // zooming through to another view (js/zoomview.js): the cards it does not have close at once, and its own open once it stands still
    window.addEventListener("hso-pass", (e) => { const keep = cardsOf(e.detail); each(".hs-card", c => { if (!keep[c.dataset.for]) c.hidden = true; }); });
    // Only the missions the view on screen draws at its moment are listed (user request, 2026-11-27): the list follows
    // the date (no Geotail after 2022) and the view (no Parker on the Magnetosphere view). The view says which, each time
    // the set changes ("hso-missions"); a mission that is off is still drawn-but-hidden, so it stays listed to turn back on.
    let present = scene.missionsInView;
    const inView = () => (present ? OFFERED.filter(k => present.includes(k)) : []);
    // the closed View button, as Helios's: a dot in its color for each thing drawn, their names in the tooltip
    const viewDots = () => {
      const r = rungNow, hid = hiddenOf(st.hidden), sum = hiddenSummary(inView().filter(k => hid.includes(k)).length);
      const drawn = [sum && [sum, "#919199"],
        (r === "sun" || r === "l1") && st.cme && window.CME && ["CMEs (DONKI)", "#ffffff"],
        r === "sun" && st.corona && window.CORONA && ["coronagraphs", "#8fb7ff"],
        group === "earth" && st.model !== "off" && (st.lines || st.ref) && [`${st.model === "t89" ? "T89" : "IGRF"} lines`, "#8fd3ff"],
        r === "mag" && st.belts !== "off" && [st.belts === "electron" ? "e⁻ > 1 MeV" : "p⁺ > 10 MeV", st.belts === "electron" ? "#9be15d" : "#8faeff"]].filter(Boolean);
      box.querySelector(".hv-dots").innerHTML = drawn.map(([, c]) => `<i style="--c:${c}"></i>`).join("");
      btn.title = `What the view draws: missions, field lines and boundaries${drawn.length ? `\nDrawn: ${drawn.map(([n]) => n).join(" · ")}` : ""}`;
    };
    let listKey = null;
    const renderMissions = () => {
      const key = present ? inView().join(",") : "?";        // "?": not yet known (before the view's first frame)
      if (key === listKey) return;
      listKey = key;
      const groups = MISSIONS.map(([title, ms]) => [title, ms.filter(([k]) => present && present.includes(k))]).filter(([, ms]) => ms.length);
      box.querySelector(".hv-mlist").innerHTML = groups.length
        ? groups.map(([title, ms]) => `<p class="hv-mg">${title}</p><div class="hv-mgrid">${ms.map(([k, label]) => `<label class="hv-mi"><input type="checkbox" data-mission="${k}"><span>${label}</span></label>`).join("")}</div>`).join("")
        : `<p class="hv-mnone">${present ? "This view draws no spacecraft at this moment." : "The view is loading."}</p>`;
      box.querySelector(".hv-mb").hidden = !groups.length;
      box.querySelector(".hv-miss .hv-note").hidden = !groups.length;
    };
    window.addEventListener("hso-missions", (e) => { present = e.detail; renderMissions(); sync(); });
    // The CMEs group's status line and its list: one row a front, with the number it has on the Sun view, then one row a
    // predicted arrival, with its letter there. A row picked (or its mark on the view) opens that CME's details under it
    // and lights it in both; a second click closes them. DONKI's words (instrument names, source regions) are set as text,
    // never as markup.
    const mk = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; };
    const cmeDetail = (f) => {                              // one CME's fit, its WSA–Enlil runs and its page in DONKI
      const d = mk("div", "hv-cme-detail"), a = mk("p", "", f.detail);
      d.append(a);
      if (f.enlil.length) d.append(mk("p", "runs", f.enlil.join("\n")));
      if (window.NOW_GLOBE && f.drawnBy) d.append(mk("p", "", f.drawnBy));
      if (f.link) {
        const p = mk("p", "hv-cme-link"), l = mk("a", "", "This CME in DONKI");
        l.href = f.link; l.target = "_blank"; l.rel = "noopener"; p.append(l); d.append(p);
      }
      return d;
    };
    const cmeRow = (no, color, id, title, line, open) => {
      const li = mk("li"), b = mk("button", "cme-row"), i = mk("i", "", no);
      b.type = "button"; b.dataset.cme = id; b.style.setProperty("--c", color); b.setAttribute("aria-expanded", String(open));
      const t = mk("span", "cme-t"); t.append(mk("b", "", title)); if (line) t.append(mk("small", "", line.replace(/(\d)-(\d)/g, "$1\u2011$2").replace(/ ([±]) (\d+) h/g, " $1\u00a0$2\u00a0h")));   // no line break inside a date or a span
      b.append(i, t); li.append(b);
      return li;
    };
    let cmeShownKey = "";
    /** Beside the present a CME still to come has its hour on the reader's own clock, and in UTC after it (js/now-words.js). */
    const ownOf = (t) => (window.NowWords && NowWords.coming(t, Date.now()) ? NowWords.ownTime(t, Date.now()) : ""), says = (x, line) => (window.NOW_GLOBE && x.card ? x.card(ownOf) : line);
    const renderCME = () => {
      const g = side && side.querySelector('[data-for="cme"]');
      if (!g || !scene.cmeInfo) return;
      const info = scene.cmeInfo(), fr = st.cme ? info.fronts : [], ar = st.cme ? info.arrivals : [], list = g.querySelector(".cme-list");
      const f = fr.find(x => x.id === st.cmePick);
      if (scene.cmeSelect) scene.cmeSelect(f ? f.id : "");
      g.querySelector(".hv-cme-status").textContent = info.status;
      list.hidden = !fr.length;
      const key = JSON.stringify([fr.map(x => [x.id, x.no, x.lines, x.color, says(x)]), ar, ar.map(a => says(a)), f && [f.id, f.detail, f.enlil]]);
      if (key === cmeShownKey) return;
      cmeShownKey = key;
      const at = list.scrollTop, had = list.contains(document.activeElement) ? [document.activeElement.dataset.cme, document.activeElement.dataset.at || ""] : null;
      const rows = fr.map(x => { const li = cmeRow(x.no, x.color, x.id, x.lines[0].replace(/^CME /, ""), says(x, x.lines[1]), x === f); if (x === f) li.append(cmeDetail(x)); return li; });
      if (ar.length) rows.push(mk("li", "cme-sub", "Arrivals at other spacecraft (WSA–Enlil)"), ...ar.map(a => { const li = cmeRow(a.no, a.color, a.id, a.place, says(a, a.line).replace(/^WSA–Enlil: /, ""), !!f && f.id === a.id); li.firstChild.dataset.at = a.place; li.firstChild.removeAttribute("aria-expanded"); return li; }));
      list.replaceChildren(...rows);
      fitList();
      list.scrollTop = at;
      if (had) { const b = [...list.querySelectorAll(".cme-row")].find(b => b.dataset.cme === had[0] && (b.dataset.at || "") === had[1]); if (b) b.focus({ preventScroll: true }); }
    };
    window.addEventListener("hso-cme", renderCME);
    /** The list of CMEs takes the height its column leaves free, so fewer rows are out of sight; on a phone it keeps the
     *  style sheet's, and the view stays in sight. */
    const fitList = () => {
      const l = side && side.querySelector(".cme-list");
      if (!l) return;
      const at = l.scrollTop;
      l.style.maxHeight = "";
      if (l.offsetHeight && window.innerWidth >= 700 && l.scrollHeight > l.clientHeight) {
        const least = l.offsetHeight;
        l.style.maxHeight = "none";
        l.style.maxHeight = `${Math.max(least, l.offsetHeight - Math.max(0, side.scrollHeight - side.clientHeight))}px`;
      }
      l.scrollTop = at;
    };
    window.addEventListener("resize", fitList);
    /** An open list of events or satellites is as long as its column has room for, three lines at the least: longer, its card ran off the column, and one scrolled inside the other. */
    const fitLong = () => {
      for (const l of side ? side.querySelectorAll(".nat-list[open] div, .sl-list[open] div") : []) {
        const at = l.scrollTop; l.style.maxHeight = ""; const over = side.scrollHeight - side.clientHeight;
        if (over > 0 && l.offsetHeight) l.style.maxHeight = `${Math.max(66, l.offsetHeight - over)}px`;
        l.scrollTop = at;
      }
    };
    /** Picks a CME, or lets go of the one picked; its row, with its details, comes into sight in the list. */
    const pickCME = (id, show) => {
      st.cmePick = st.cmePick === id ? "" : id;
      if (show && st.cmePick) openCard("cme");
      sync();
      const row = st.cmePick && [...side.querySelectorAll(".cme-row")].find(b => b.dataset.cme === id && !b.dataset.at), list = side.querySelector(".cme-list");
      if (!row) return;
      const li = row.parentElement, top = li.offsetTop;
      if (show || top < list.scrollTop || top + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = Math.max(0, top - 4);
    };
    window.addEventListener("hso-cme-pick", (e) => { if (side && scene.rung === "sun") pickCME(e.detail, true); });
    // the CME under the pointer, on the view or in the list, is lit in both
    const lightCME = (id) => { if (side) side.querySelectorAll(".cme-row").forEach(b => b.classList.toggle("lit", !!id && b.dataset.cme === id)); };
    window.addEventListener("hso-cme-over", (e) => lightCME(e.detail));
    if (side) {
      const over = (e) => { const b = e.target.closest(".cme-row"), id = b ? b.dataset.cme : ""; if (scene.cmeLook) scene.cmeLook(id); lightCME(id); };
      side.addEventListener("pointerover", over); side.addEventListener("pointerleave", () => { if (scene.cmeLook) scene.cmeLook(""); lightCME(""); });
      side.addEventListener("focusin", over);
    }
    // The Coronagraphs group's lines: one per coronagraph, set as text.
    const renderCorona = () => {
      const g = side && side.querySelector('[data-for="corona"]');
      if (!g || !scene.coronaInfo) return;
      const lines = scene.coronaInfo().lines, el = g.querySelector(".hv-corona-status");
      el.replaceChildren(...lines.map((l) => { const d = document.createElement("span"); d.textContent = l; return d; }));
    };
    window.addEventListener("hso-corona", renderCorona);
    // The Aurora card's lines (the LEO view's legend, told by the view as it draws), set as text. Its parts follow the
    // choice: the sky's row, scale, switches and captions with Observed or Both; the oval's line with Oval or Both; the
    // stations' key and the credits always.
    const ACK_FOR = { all: ["themis", "trexRGB", "smile"], white: ["themis"], color: ["trexRGB", "smile"], red: ["rego"] };
    const UC_FOR = { all: "Frames, montages and skymaps: University of Calgary (data.phys.ucalgary.ca).", white: "Frames, montages and skymaps: University of Calgary (data.phys.ucalgary.ca).", color: "Montages and skymaps: University of Calgary (data.phys.ucalgary.ca).",
                     red: "Frames, montages, skymaps and calibration: University of Calgary (data.phys.ucalgary.ca)." };
    /** The cards go on below the edge of their column: its last lines fade. */
    const moreBelow = () => { if (side) side.classList.toggle("goes-on", !side.hidden && side.scrollHeight - side.clientHeight - side.scrollTop > 6); };
    if (side) {
      side.addEventListener("scroll", moreBelow, { passive: true });
      side.addEventListener("toggle", () => { fitList(); fitLong(); moreBelow(); }, true);
      if (window.ResizeObserver) { const ro = new ResizeObserver(() => { fitLong(); moreBelow(); }); ro.observe(side); side.querySelectorAll(".hs-card").forEach(c => ro.observe(c)); }
    }
    const renderAurora = () => {
      const g = side && side.querySelector('[data-for="aurora"]');
      if (!g) return;
      const a = st.aurora, oval = a === "oval" || a === "both", obs = a === "observed" || a === "both";
      const info = scene.auroraInfo ? scene.auroraInfo() : null, sky = obs && info ? info.sky : null;
      const put = (sel, s) => { const el = g.querySelector(sel); el.textContent = s || ""; el.hidden = !s; };
      g.querySelector(".ac-off").hidden = a !== "off";
      g.querySelector(".ac-skyrow").hidden = !obs;
      g.querySelector(".ac-obs").hidden = !obs;
      g.querySelector(".ac-oval").hidden = !oval;
      g.querySelector(".ac-oval span").textContent = info ? info.oval : "Starkov 1994";
      g.querySelector(".ac-dif").hidden = !(oval && info && info.diffuse);
      g.querySelector(".ac-scale").hidden = !(sky && sky.scale);
      g.querySelector(".ac-scale-t").textContent = sky && sky.scale ? sky.scale : "";
      const ramp = g.querySelector(".ac-ramp");
      ramp.hidden = !(sky && info.ramp); ramp.className = `ac-ramp ${sky && info.ramp ? info.ramp : ""}`;
      put(".ac-sky-t", obs ? (sky ? sky.sky : "Sky images · loading the day…") : "");
      put(".ac-cond-t", sky ? sky.condition : "");
      // the networks with a camera in service that day, each in its marker color
      const nets = g.querySelector(".ac-nets"), list = info ? info.nets : [], nk = list.map(n => n.k).join(",");
      if (nets.dataset.k !== nk) {
        nets.dataset.k = nk;
        nets.replaceChildren(...list.map(n => { const s = document.createElement("span"), i = document.createElement("i"); i.className = "ac-dot"; i.style.setProperty("--c", n.color); s.append(i, n.name); return s; }));
      }
      // (before December 2005 no camera was running: no key, no hint and no switches for what is not there)
      nets.hidden = g.querySelector(".ac-marks").hidden = !!info && !list.length;
      g.querySelectorAll(".ac-obs .hv-row").forEach(el => { el.hidden = !!info && !list.length; });
      if (scene.ground) GroundCard.renderSky(g, info && info.air, !info || !!list.length);
      put(".ac-status", info && info.status);
      put(".ac-feet", info && info.feet);
      put(".ac-hint", info && list.length ? info.hint : "");
      // every station of the day as a button: the marks on the globe can be reached with a pointer only
      const all = g.querySelector(".ac-list"), sts = (info && info.stations) || [], sk = sts.map(s => `${s.code}${s.on ? 1 : 0}${s.sky || ""}`).join(",");
      all.hidden = !sts.length;
      if (all.dataset.k !== sk) {
        const had = all.contains(document.activeElement) ? document.activeElement.dataset.station : null;
        all.dataset.k = sk;
        all.querySelector("summary").textContent = `The day's ${sts.length} station${sts.length === 1 ? "" : "s"}`;
        all.querySelector("div").replaceChildren(...sts.map(s => {
          const b = document.createElement("button"), i = document.createElement("i");
          b.type = "button"; b.dataset.station = s.code; b.className = s.on ? "on" : ""; b.title = `${s.name}. Opens its keogram.`; b.setAttribute("aria-label", `${s.name}, ${s.code.toUpperCase()}: ${s.on ? info.marks[0] : info.marks[1]}.${s.sky ? ` Sky: ${s.sky}.` : ""} Opens its keogram.`);
          i.className = "ac-dot"; i.style.setProperty("--c", s.color); b.append(i, s.code.toUpperCase()); return b;
        }));
        if (had) { const b = all.querySelector(`[data-station="${had}"]`); if (b) b.focus(); }
      }
      // the credits for what is drawn: the sky's networks (the line drawn, which may be white light standing in for
      // another), then the oval's sources
      const line = info && ACK_FOR[info.line] ? info.line : st.sky;
      const drawn = sky && sky.nets && sky.nets.length ? ACK_FOR[line].filter(k => sky.nets.includes(k)) : ACK_FOR[line];   // (the networks with a picture on show; all that may be, before the first)
      const parts = [...(obs && window.Keogram && Keogram.ACK ? [...drawn.map(k => Keogram.ACK[k]), UC_FOR[line], "Cloud verdicts: UCalgary's classifier, through AuroraX."] : []),
                     ...(oval ? ["Oval: Starkov (1994), with the coefficients of Sigernes et al. (2011), on IGRF-14's dipole (IAGA).", ...(info ? [info.ovalFrom] : [])] : [])];
      const cr = g.querySelector(".ac-credit"), full = parts.join(" ");
      cr.textContent = full; cr.title = full; cr.hidden = !full;
      moreBelow();
    };
    window.addEventListener("hso-aurora", renderAurora);
    // GROUND: the Ground card's lines (js/ground-card.js), told by the view as it draws
    const renderGround = () => { const g = side && side.querySelector('[data-for="ground"]'); if (g && scene.ground) { GroundCard.render(g, scene.groundInfo(), { on: st.ground === "mag", arrows: st.arrows }); moreBelow(); }
      // (at the present the card is not shown on a phone or in a window as small: View has its switch there, and says what the card says of the data)
      const cap = box.querySelector(".hv-mag-cap"); if (cap && g) cap.textContent = g.querySelector(st.ground === "mag" ? ".gc-credit" : ".hs-off").textContent; };
    window.addEventListener("hso-ground", renderGround);
    // WEATHER: its card, and on a phone its rows in this panel (js/weather-card.js), told by the view as it draws
    const renderWeather = () => { if (!scene.weather) return; const i = scene.weatherInfo(); WeatherCard.render(side && side.querySelector('[data-for="weather"]'), i, st); WeatherCard.render(box.querySelector(".wx-phone"), i, st); moreBelow(); };
    window.addEventListener("hso-weather", renderWeather);
    const syncWeather = () => {
      if (!scene.weather) return;
      scene.setWeather({ mode: st.weather, level: st.wxLevel, color: st.wxColor, clouds: st.wxClouds, pressure: st.wxPressure, own: st.wxOwn });
      for (const [k, v] of [["weather", st.weather], ["wxlevel", st.wxLevel], ["wxcolor", st.weather === "both" && st.wxColor === "none" ? "wind" : st.wxColor], ["wxclouds", st.wxClouds]]) each(`[data-${k}]`, b => b.setAttribute("aria-pressed", String(b.dataset[k] === v)));
      each("[data-wx]", c => { c.checked = st.wxPressure; });
      each(".wx-phone", el => { el.hidden = st.weather === "off"; });
    };
    /** The address says what is drawn: all layers' words in one change of it (a browser allows only so many of them). */
    const syncAddress = () => {
      const was = new URL(location.href); let u = new URL(location.href);
      for (const [there, card] of [[scene.weather, window.WeatherCard], [scene.nature, window.NatureCard], [scene.iono, window.IonoCard], [scene.satellites, window.SatellitesCard], [window.Lens && (lensed || was.searchParams.has("lens")), window.Lens]]) if (there) u = card.toLink(u, st);
      if (u.href !== location.href) history.replaceState(history.state, "", u);
    };
    // NATURE: the same for the natural events (js/nature-card.js)
    const renderNature = () => { if (!scene.nature) return; const i = scene.natureInfo(); NatureCard.render(side && side.querySelector('[data-for="nature"]'), i, st); NatureCard.render(box.querySelector(".nat-phone"), i, st); moreBelow(); };
    window.addEventListener("hso-nature", renderNature);
    const syncNature = () => {
      if (!scene.nature) return;
      scene.setNature({ on: st.nature === "on", kinds: NatureCard.listed(st) });
      each("[data-nature]", b => b.setAttribute("aria-pressed", String(b.dataset.nature === st.nature)));
      each(".nat-phone", el => { el.hidden = st.nature === "off"; });
    };
    // IONO: its card, and its rows in this panel on a phone (js/iono-card.js)
    const renderIono = () => { if (!scene.iono) return; const i = scene.ionoInfo(); IonoCard.render(side && side.querySelector('[data-for="iono"]'), i, st); IonoCard.render(box.querySelector(".io-phone"), i, st); moreBelow(); };
    window.addEventListener("hso-iono", renderIono);
    const syncIono = () => { if (!scene.iono) return; scene.setIono({ mode: st.iono, dim: st.ionoDim }); IonoCard.press(each, st); };
    // SATELLITES: the same for theirs (js/satellites-card.js)
    const renderSatellites = () => { if (!scene.satellites) return; const i = scene.satellitesInfo(); SatellitesCard.render(side && side.querySelector('[data-for="satellites"]'), i, st); SatellitesCard.render(box.querySelector(".sl-phone"), i, st); moreBelow(); };
    window.addEventListener("hso-satellites", renderSatellites);
    const syncSatellites = () => {
      if (!scene.satellites) return;
      scene.setSatellites({ mode: st.satellites, names: st.satNames });
      each("[data-satellites]", b => b.setAttribute("aria-pressed", String(b.dataset.satellites === st.satellites)));
      each(".sl-phone", el => { el.hidden = st.satellites === "off"; });
    };
    // a click on the Sun, on the Sun view: the coronagraph discs on and the view turned to them (the button below)
    window.addEventListener("hso-sun-click", () => { if (scene.rung !== "sun") return; st.corona = true; sync(); if (scene.coronaFraming) scene.coronaFraming(); });
    // LENS: one is picked in the button's panel
    const toLens = (key) => { pickLens(key); sync(); window.dispatchEvent(new CustomEvent("hso-lens", { detail: key })); };
    /** One lens: its layers alone, and its cards. Its card comes open where there is room beside the globe and the reader has not folded it; the aurora's (Space weather has it too), a long one, opens at its own +. */
    const pickLens = (key) => { led = key; Object.assign(st, Lens.set(key, st)); there.clear(); for (const c of Lens.CARDS[key] || []) there.add(c); showLens(key); };
    const showLens = (key) => { shownOnLEO.clear(); if (key !== "space" && key !== "aurora" && host.clientWidth >= NARROW - 100 && host.clientHeight >= 600) for (const c of Lens.CARDS[key] || []) if (!st[`${c}Min`]) shownOnLEO.add(c); };
    const syncLens = () => {
      if (!lensed) return;
      const on = Lens.layers(st), says = Lens.says(st), lead = leader(), beside = Lens.besides(lead);
      box.querySelector(".hv-lens b").textContent = says;
      if (one()) { btn.setAttribute("aria-label", `Lens: ${says}. Opens the choice of what the globe shows`); btn.title = "What the globe shows"; } else btn.removeAttribute("aria-label");
      box.querySelector(".hv-top b").textContent = one() ? "Lens" : "View";
      for (const b of box.querySelectorAll("[data-lens]")) b.setAttribute("aria-pressed", String(b.dataset.lens === (lead || "none")));
      const ground = side && side.querySelector('[data-for="ground"]');   // (where its card is on the screen, the magnetometers' switch is there)
      for (const b of box.querySelectorAll(".hv-also [data-layer]")) b.hidden = !beside.includes(b.dataset.layer) || (b.dataset.layer === "magnetometers" && !!ground && !!ground.offsetParent);
      each("[data-layer]", b => b.setAttribute("aria-pressed", String(on[b.dataset.layer])));
      const k = JSON.stringify([on, lead, st.readings]); if (k !== drawnNow) { drawnNow = k; window.dispatchEvent(new CustomEvent("hso-layers", { detail: { lead, readings: !!st.readings, aurora: on.aurora } })); }   // (the key under the globe, and whether the readings stand: js/now-globe.js)
    };
    let drawnNow = "";
    let sentHidden = null;
    const sync = () => {
      if (window.Lens) Lens.keep(st);
      syncCards();
      scene.setFieldModel(st.model);
      const hid = hiddenOf(st.hidden);
      if (st.hidden !== sentHidden) { sentHidden = st.hidden; scene.setHiddenMissions(hid); }
      renderMissions();
      each("[data-mission]", c => { c.checked = !hid.includes(c.dataset.mission); });
      const here = inView(), sum = hiddenSummary(here.filter(k => hid.includes(k)).length);   // this view's, as listed
      box.querySelector(".hv-ms").textContent = present && !here.length ? "none in this view" : sum || "all shown";
      box.querySelector(".hv-ml").hidden = !st.mOpen;
      box.querySelector(".hv-mh").setAttribute("aria-expanded", String(st.mOpen));
      for (const k of FLAGS) scene.setView(k, st[k]);
      scene.setView("belts", st.belts);
      each("[data-belts]", b => b.setAttribute("aria-pressed", String(b.dataset.belts === st.belts)));
      box.querySelector(".hv-belt-cap").textContent = st.belts === "off" ? "NASA's AE-8 (electrons > 1 MeV) and AP-8 (protons > 10 MeV) models, cut through the dipole's equator and the noon–midnight plane."
        : `${st.belts === "electron" ? "AE-8: electrons above 1 MeV" : "AP-8: protons above 10 MeV"}. Solar maximum or minimum by the date. Brighter is more flux.`;
      // the Aurora card: the sky's line with Observed or Both, else none; the oval with Oval or Both; and the LEO view's
      // own legend left off, the card saying it
      if (scene.setSkyLine) scene.setSkyLine(st.aurora === "observed" || st.aurora === "both" ? st.sky : "off");
      scene.setView("oval", st.aurora === "oval" || st.aurora === "both");
      scene.setView("auroraCard", !!side);
      each("[data-aurora]", b => b.setAttribute("aria-pressed", String(b.dataset.aurora === st.aurora)));
      if (scene.ground) { scene.setGround(st.ground === "mag", st.arrows); scene.setAirSky(st.skyReports && !st.lensed); }   // GROUND
      scene.setView("cams", !st.lensed);                     // LENS: the cameras' marks are the aurora's
      each("[data-ground]", b => b.setAttribute("aria-pressed", String(b.dataset.ground === st.ground)));
      each("[data-arrows]", b => b.setAttribute("aria-pressed", String(b.dataset.arrows === st.arrows)));
      scene.setView("cmeMode", st.cmeMode);
      each("[data-cmemode]", b => b.setAttribute("aria-pressed", String(b.dataset.cmemode === st.cmeMode)));
      each(".hv-cme-cap", el => { el.textContent = CME_MODE_CAP[st.cmeMode]; });
      // the cards: Off and On, the chips, and whether a card is folded to its title
      each("[data-on]", b => b.setAttribute("aria-pressed", String((st[b.dataset.on] ? "1" : "0") === b.dataset.val)));
      each("[data-flip]", b => b.setAttribute("aria-pressed", String(!!st[b.dataset.flip])));
      each(".hs-card", c => {
        const on = isOn(c.dataset.key), min = isFolded(c.dataset.key, on), m = c.querySelector(".hs-min");
        c.classList.toggle("off", !on); c.classList.toggle("min", min);
        m.textContent = min ? "+" : "−"; m.title = min ? "Show" : "Minimize"; m.setAttribute("aria-label", `${min ? "Show" : "Minimize"} this panel`);
      });
      renderCME();
      renderCorona();
      renderAurora();
      renderGround();
      syncWeather(); renderWeather();
      syncNature(); renderNature();
      syncIono(); renderIono();
      syncSatellites(); renderSatellites();   // SATELLITES
      syncAddress(); syncLens();
      each("[data-sky]", b => b.setAttribute("aria-pressed", String(b.dataset.sky === st.sky && (st.aurora === "observed" || st.aurora === "both"))));
      each("[data-model]", b => b.setAttribute("aria-pressed", String(b.dataset.model === st.model)));
      each("[data-view]", c => { c.checked = st[c.dataset.view]; if (c.dataset.view === "lines" || c.dataset.view === "ref") c.disabled = st.model === "off"; });
      viewDots();
      modelCap();
      box.querySelector(".hv-key").hidden = st.model === "off";
      box.querySelector(".hv-past").textContent = st.model === "igrf" ? "past 60 Rₑ" : "open";   // (the internal field alone has no open flux: js/hsoview.js, pastLimit)
      try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* this visit only */ }
    };
    /** What the lines are traced through, and at which Kp: a past moment's own, with its time; the present's changes, and is said with whose it is (js/hsoview.js). */
    const modelCap = () => {
      const kp = scene.kp.toFixed(1), words = scene.kpWords, said = scene.kpSaid, el = box.querySelector(".hv-model-cap");
      const at = scene.kpTime !== null ? (scene.kpAssumed ? `at an assumed Kp of ${kp}. ${scene.kpWhy}` : `for Kp ${kp} at ${scene.kpTime}.`)
        : !said ? `at the moment's Kp, ${kp}.` : /^assumed/.test(words) ? `at an ${words}. ${said}` : `at ${words.replace(/^forecast /, "")}. That is ${said}.`;
      const t = st.model === "off" ? "Nothing is traced." : st.model === "igrf" ? "IGRF-14 alone: the internal field, with no open flux. The trace stops at 60 Rₑ. A line that goes past it is dashed." : `IGRF-14 with T89 (Tsyganenko 1989) ${at}`;
      if (el.textContent !== t) el.textContent = t;
    };
    for (const e of ["hso-kp", "hso-fleet"]) window.addEventListener(e, modelCap);   // ("hso-fleet": also when the Kp of a past moment did not come)
    btn.addEventListener("click", (e) => {
      panel.hidden = !panel.hidden; btn.setAttribute("aria-expanded", String(!panel.hidden));
      if (!one() || panel.hidden) return;
      panel.scrollTop = 0; const lit = box.querySelector(".hv-lenses [aria-pressed=true]") || box.querySelector(".hv-lenses button");
      if (!e.detail) lit.focus({ preventScroll: true });       // (opened with a key: the keyboard goes along)
    });
    // a finger on the scene closes the panel, which covers most of it on a phone; with a mouse it stays open beside what it changes
    window.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse" && !panel.hidden && !box.contains(e.target)) HsoDevice.after(e, () => { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); }); }, true);
    // a click on the Sun folds both cards to their titles where its Coronagraphs window would cover them (not saved: a
    // card's + opens it again, and so does leaving the view)
    window.addEventListener("hso-side-tuck", () => { if (side && !side.hidden) { tucked = true; shown.clear(); sync(); } });
    const SIDE_ON = ["cme", "cmeEarthOnly", "corona"], SIDE_FLIP = ["coronaLasco", "coronaStereo", "coronaKcor", "coronaCcor", "coronaPunch"], SIDE_MIN = ["cmeMin", "coronaMin", "auroraMin", "groundMin", "weatherMin", "natureMin", "ionoMin", "satellitesMin"];
    const onClick = (e) => {
      const ln = lensed && e.target.closest("[data-lens]"); if (ln) { toLens(ln.dataset.lens); return; }
      const mg = e.target.closest(".hv-globe .hv-mh"); if (mg) { const open = mg.getAttribute("aria-expanded") !== "true"; mg.setAttribute("aria-expanded", String(open)); box.querySelector(".hv-rest").classList.toggle("on", open); if (open) mg.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
      const ly = lensed && e.target.closest("[data-layer]");   // LENS: one more, or one less
      if (ly) { const was = Lens.layers(st)[ly.dataset.layer]; Object.assign(st, Lens.flip(ly.dataset.layer, st)); if (was) for (const c of ly.dataset.layer === "magnetometers" ? ["ground"] : ly.dataset.layer === "aurora" ? ["aurora", "ground"] : Lens.CARDS[ly.dataset.layer]) there.delete(c); sync(); return; }
      const on = e.target.closest("[data-on]"); if (on && SIDE_ON.includes(on.dataset.on)) { st[on.dataset.on] = on.dataset.val === "1"; sync(); }
      const au = e.target.closest("[data-aurora]"); if (au && AURORAS.includes(au.dataset.aurora)) { st.aurora = au.dataset.aurora; st.lensed = false; sync(); }
      const gr = e.target.closest("[data-ground]"); if (gr) { st.ground = gr.dataset.ground; sync(); }              // GROUND
      const ar = e.target.closest("[data-arrows]"); if (ar) { st.arrows = ar.dataset.arrows; sync(); }
      if (window.WeatherCard && WeatherCard.change(e, st)) { st.wxOwn = { deg: WeatherLayer.own.deg, tip: WeatherLayer.own.tip, ranges: WeatherLayer.own.ranges }; sync(); return; }   // WEATHER
      const wx = e.target.closest("[data-weather], [data-wxlevel], [data-wxcolor], [data-wxclouds]"); if (wx) { for (const [k, to] of [["weather", "weather"], ["wxlevel", "wxLevel"], ["wxcolor", "wxColor"], ["wxclouds", "wxClouds"]]) if (wx.dataset[k]) st[to] = wx.dataset[k]; if (st.weather !== "off") st.iono = "off"; sync(); }   // WEATHER
      if (scene.nature && NatureCard.change(e, st, scene)) { sync(); return; }   // NATURE
      if (window.IonoCard && IonoCard.change(e, st)) { if (st.iono !== "off") st.weather = "off"; sync(); return; }   // IONO
      if (window.SatellitesCard && SatellitesCard.change(e, st, scene)) { sync(); return; }   // SATELLITES
      const mt = e.target.closest("[data-magnet]"); if (mt) scene.openMagnetometer(mt.dataset.magnet);
      const fl = e.target.closest("[data-flip]"); if (fl && SIDE_FLIP.includes(fl.dataset.flip)) { st[fl.dataset.flip] = !st[fl.dataset.flip]; sync(); }
      const mn = e.target.closest("[data-min]");
      if (mn && SIDE_MIN.includes(mn.dataset.min)) {
        const k = mn.dataset.min, key = k.slice(0, -3);
        if (isFolded(key, isOn(key))) openCard(key); else { shown.delete(key); if (isOn(key) || rungNow !== "leo" || tucked) st[k] = true; }   // (one that is off is folded by itself: nothing to remember)
        sync();
      }
      const cr = e.target.closest(".cme-row"); if (cr) pickCME(cr.dataset.cme, false);
      const sn = e.target.closest("[data-station]"); if (sn && scene.openStation) scene.openStation(sn.dataset.station);
      if (e.target.closest("[data-corona-window]")) window.dispatchEvent(new CustomEvent("hso-open", { detail: "corona" }));
      const b = e.target.closest("[data-model]"); if (b && MODELS.includes(b.dataset.model)) { st.model = b.dataset.model; sync(); }
      const bl = e.target.closest("[data-belts]"); if (bl && BELTS.includes(bl.dataset.belts)) { st.belts = bl.dataset.belts; sync(); }
      const sk = e.target.closest("[data-sky]"); if (sk && SKIES.includes(sk.dataset.sky)) { st.sky = sk.dataset.sky; st.aurora = st.aurora === "oval" || st.aurora === "both" ? "both" : "observed"; sync(); }   // (picked in View with the images off: they come on)
      const cm = e.target.closest("[data-cmemode]"); if (cm && CME_MODES.includes(cm.dataset.cmemode)) { st.cmeMode = cm.dataset.cmemode; sync(); }
      if (e.target.closest(".hv-mh")) { st.mOpen = !st.mOpen; sync(); }
      if (e.target.closest("[data-corona-frame]")) { st.corona = true; sync(); if (scene.coronaFraming) scene.coronaFraming(); }
      // Show all and Hide all act on the missions listed, the ones this view draws
      const all = e.target.closest("[data-mall]");
      if (all) {
        const hid = new Set(hiddenOf(st.hidden));
        for (const k of inView()) if (all.dataset.mall === "hide") hid.add(k); else hid.delete(k);
        st.hidden = OFFERED.filter(k => hid.has(k)).join(",");
        sync();
      }
    };
    box.addEventListener("click", onClick);
    if (side) side.addEventListener("click", onClick);
    const onChange = (e) => {
      const c = e.target.closest("[data-view]"); if (c) { st[c.dataset.view] = c.checked; sync(); }
      if (window.WeatherCard && WeatherCard.change(e, st)) { st.wxOwn = { deg: WeatherLayer.own.deg, tip: WeatherLayer.own.tip, ranges: WeatherLayer.own.ranges }; sync(); return; }   // WEATHER
      if (e.target.closest("[data-wx]")) { st.wxPressure = e.target.checked; sync(); }   // WEATHER
      if (scene.nature && NatureCard.change(e, st, scene)) { sync(); return; }   // NATURE
      if (window.IonoCard && IonoCard.change(e, st)) { st.wxOwn = { deg: WeatherLayer.own.deg, tip: WeatherLayer.own.tip, ranges: WeatherLayer.own.ranges }; sync(); return; }   // IONO (the line at the pointer has one switch for both)
      if (window.SatellitesCard && SatellitesCard.change(e, st, scene)) { sync(); return; }   // SATELLITES

      const m = e.target.closest("[data-mission]");
      if (m) {
        const hid = new Set(hiddenOf(st.hidden));
        if (m.checked) hid.delete(m.dataset.mission); else hid.add(m.dataset.mission);
        st.hidden = OFFERED.filter(k => hid.has(k)).join(",");   // in the list's order, so one choice always saves as one string
        sync();
      }
    };
    box.addEventListener("change", onChange);
    if (side) side.addEventListener("change", onChange);
    box.addEventListener("pointerdown", (e) => e.stopPropagation());
    const shut = () => { if (!panel.hidden) { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } };
    { const x = box.querySelector(".hv-top button"); if (x) x.addEventListener("click", () => { shut(); btn.focus({ preventScroll: true }); }); }   // (on a phone the panel is a sheet with a title: css/now-globe.css)
    document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; const back = one() && panel.contains(document.activeElement); shut(); if (back) btn.focus({ preventScroll: true }); });
    // A click anywhere else closes it (user report, 2026-11-12); a drag that turns the view leaves it open, so the lines
    // can be watched as the view turns.
    let downAt = null;
    window.addEventListener("pointerdown", (e) => { downAt = e.pointerType === "mouse" && !panel.hidden && !box.contains(e.target) ? [e.clientX, e.clientY] : null; }, true);
    window.addEventListener("pointerup", (e) => { if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 6) shut(); downAt = null; }, true);
    if (lensed) { const first = asked === "none" ? null : asked || Lens.of(st) || "space"; led = first; for (const c of Lens.CARDS[first] || []) there.add(c); if (asked) showLens(asked); }   // LENS: the one the page opens with
    showGroup(scene.rung || "mag");
    sync();
  }

  // ───────────────────────── the full-screen HSO screen ─────────────────────────
  /**
   * Helios's HSO screen at full size: the view and its time machine, with data windows that open over it as the app's
   * do (HSOScreen: FloatingPanel + SpacecraftDataPanel). A window opens 540 × 752 pt, cascading 44 pt from the last, on
   * ±30 min around the event; one opened while the time machine is away from the event is pinned to that time.
   */
  // ───────────────────────── the Coronagraphs window (2026-12-17) ─────────────────────────
  /** Windows that are not a spacecraft's: the name and color for the bar and the dock. */
  const PANELS = { corona: { name: "Coronagraphs", col: "#d8663a" } };
  const winMeta = (k) => (Object.hasOwn(CRAFT, k) ? CRAFT[k] : PANELS[k]);
  const tintHex = (n) => `#${n.toString(16).padStart(6, "0")}`;
  const CORONA_MORE = { kcor: " Daytime at Mauna Loa, in clear skies.", punch: " Its pictures reach Helioviewer six to eight weeks late.",
                        ccor1: " NOAA SWPC keeps the last day only.", ccor2: " NOAA SWPC keeps the last day only." };
  const coronaBlurb = (ch) => `${ch.name}: the corona out to ${ch.wide ? `${ch.field}° from the Sun` : `${ch.field} R☉`}, seen from ${ch.key === "kcor" ? "the ground" : ch.view === "Earth" ? "Earth orbit" : ch.view}.${CORONA_MORE[ch.key] || ""}`;
  /** The white-light coronagraphs' pictures at the view's time, flat and north-up as Helioviewer and NOAA SWPC render
   *  them: SOHO LASCO C2 and C3, STEREO COR1 and COR2, MLSO K-Cor, PUNCH, and for the last day NOAA's CCOR-1 and CCOR-2.
   *  A click on the Sun opens it beside SDO's window. The pictures are the ones the Sun view hangs as discs
   *  (js/corona.js, through the view's coronaFrames), so each is read once for both. They are drawn, never read. */
  function CoronaWindow(host) {
    const el = host.el;
    el.classList.add("fw", "sunw", "corw");
    el.innerHTML = `<div class="fw-bar">
        <span class="tl"><button class="tl-c" aria-label="Close"></button><button class="tl-m" aria-label="Minimize"></button><button class="tl-z" aria-label="Fill the screen"></button></span>
        <span class="sun-name"><i class="sw" style="--c:${PANELS.corona.col}"></i>Coronagraphs<em>the corona in white light</em></span>
      </div>
      <div class="sun-tools">
        <span class="sun-chips"></span>
        <label class="sun-quad" title="Running difference: only what brightened since an earlier frame, whose time each picture names"><input type="checkbox">Difference</label>
      </div>
      <div class="sun-body"><div class="cor-grid"></div></div>
      <div class="sun-foot"><span class="sun-blurb"></span><span class="sun-src">Helioviewer · NOAA SWPC</span></div>
      <span class="fw-grip" aria-hidden="true"></span>`;
    const grid = $(".cor-grid", el), chipsEl = $(".sun-chips", el), blurbEl = $(".sun-blurb", el);
    const st = { one: null, diff: false };                   // one: a coronagraph's key, or null for all of them
    const W = { n: "corona", el, host };
    const tiles = new Map();                                 // channel key → { cell, cv, name, cap, drawn }
    let dead = false, lastChips = "", lastGrid = "";
    function draw() {
      if (dead) return;
      const sc = host.scene(), list = sc && sc.coronaFrames ? sc.coronaFrames().list : [];
      if (st.one && !list.some(x => x.ch.key === st.one)) st.one = null;
      // all of them: the ones with a picture, or still finding one; the rest are named in the footer
      const none = st.one ? [] : list.filter(x => !x.im && !/finding/.test(x.line));
      const shown = st.one ? list.filter(x => x.ch.key === st.one) : list.filter(x => !none.includes(x));
      const chipKey = `${list.map(x => x.ch.key).join()}|${st.one}`;
      if (chipKey !== lastChips) {
        lastChips = chipKey;
        chipsEl.innerHTML = `<button data-ch="" style="--tint:#9aa0aa" aria-pressed="${!st.one}" title="Every coronagraph with pictures at this time">All</button>`
          + list.map(x => `<button data-ch="${x.ch.key}" style="--tint:${tintHex(x.ch.tint)}" aria-pressed="${st.one === x.ch.key}" title="${esc(coronaBlurb(x.ch))}">${esc(x.ch.label)}</button>`).join("");
      }
      // the columns that make the square tiles largest in the room there is
      const n = shown.length, gw = grid.clientWidth || 400, gh = grid.clientHeight || 400;
      let cols = 1, side = 0;
      for (let c = 1; c <= Math.max(1, Math.min(n, 5)); c++) { const sd = Math.min(gw / c, gh / Math.ceil(n / c)); if (sd > side + 0.5) { side = sd; cols = c; } }
      grid.style.gridTemplateColumns = `repeat(${cols}, ${Math.floor(side)}px)`;
      const gridKey = shown.map(x => x.ch.key).join();
      if (gridKey !== lastGrid) {
        lastGrid = gridKey; grid.textContent = ""; tiles.clear();
        for (const x of shown) {
          const cell = document.createElement("button");
          cell.type = "button"; cell.className = "cor-cell"; cell.dataset.ch = x.ch.key;
          cell.innerHTML = `<canvas width="512" height="512"></canvas><b style="color:${tintHex(x.ch.tint)}"></b><span></span>`;
          grid.appendChild(cell);
          tiles.set(x.ch.key, { cell, cv: $("canvas", cell), name: $("b", cell), cap: $("span", cell), drawn: "" });
        }
        if (!n) grid.innerHTML = `<p class="sun-note">No coronagraph has a picture within 3 h of this time.</p>`;
      }
      for (const x of shown) {
        const T = tiles.get(x.ch.key), diff = st.diff && !!x.diff, pic = diff ? x.diff : x.im;
        const line = x.line.startsWith(`${x.ch.name}: `) ? x.line.slice(x.ch.name.length + 2) : x.line;
        T.name.textContent = diff ? `${x.ch.label} · difference${x.before ? ` from ${new Date(x.before).toISOString().slice(11, 16)} UT` : ""}` : x.ch.label;
        T.cap.textContent = st.diff && pic && !diff ? `${line} No earlier frame yet for a difference.` : line;
        T.cell.title = st.one ? "Back to every coronagraph" : `${x.ch.name}: show it alone`;
        T.cell.classList.toggle("empty", !pic);
        const key = `${x.key}|${diff ? "d" : "p"}|${pic ? 1 : 0}`;
        if (key === T.drawn) continue;
        T.drawn = key;
        const g = T.cv.getContext("2d");
        g.fillStyle = "#000"; g.fillRect(0, 0, 512, 512);
        if (pic) {
          const w = pic.naturalWidth || pic.width, h = pic.naturalHeight || pic.height, k = Math.min(512 / w, 512 / h);
          g.drawImage(pic, (512 - w * k) / 2, (512 - h * k) / 2, w * k, h * k);
        }
      }
      const one = st.one ? shown[0] : null;
      blurbEl.textContent = one ? coronaBlurb(one.ch)
        : `North is up and the Sun is at the center of each picture. A picture does not say how far away a feature is.${none.length ? ` No picture near this time: ${none.map(x => x.ch.label).join(", ")}.` : ""}`;
      blurbEl.title = blurbEl.textContent;
    }
    el.addEventListener("click", (e) => {
      const chip = e.target.closest(".sun-chips button"), cell = e.target.closest(".cor-cell");
      if (chip) st.one = chip.dataset.ch || null;
      else if (cell) st.one = st.one ? null : cell.dataset.ch;
      else return;
      draw();
    });
    $(".sun-quad input", el).addEventListener("change", (e) => { st.diff = e.target.checked; const sc = host.scene(); if (sc && sc.coronaPanel) sc.coronaPanel(true, st.diff); draw(); });
    const onFrames = () => draw();
    window.addEventListener("hso-corona-frames", onFrames);
    const sized = window.ResizeObserver ? new ResizeObserver(() => draw()) : null;   // the tiles fit the window as it is resized
    if (sized) sized.observe(grid);
    W.redraw = draw;
    W.onTime = draw;
    W.destroy = () => { dead = true; if (sized) sized.disconnect(); window.removeEventListener("hso-corona-frames", onFrames); const sc = host.scene(); if (sc && sc.coronaPanel) sc.coronaPanel(false); };
    { const sc = host.scene(); if (sc && sc.coronaPanel) sc.coronaPanel(true, st.diff); }
    draw();
    return W;
  }

  function Stage(D, S, stars) {
    const root = $("#stage");
    if (!root) return;
    const ev = D.m.event, body = $("#stage-body"), layer = $("#stage-wins"), dock = $("#stage-dock");
    const wins = [];
    let z = 10, scrubbed = false;
    // ?t=now (hso-now.js): the view follows the clock; the time bar's button goes back to the present
    /** The moment a data window opened now is held at: the one shown, where the time bar was moved to it; null: the page's own (also where the
     *  present's strip of time stands outside the hours the windows load). */
    const pinAt = (t) => (scrubbed && t >= ev.span[0] && t <= ev.span[1] ? t : null);
    const NOWM = LIVE && !!SRC.now, home = () => (NOWM ? clamp(SRC.nowT(), ev.span[0], ev.span[1]) : ev.crossing);

    // GROUND: where the key of the magnetometers' arrows stands, px: [from the left, its foot above the view's]. Beside the Now panel where that reaches down to
    // it, and above the cards at the right where they leave no room beside them, as on a phone; none (null) where they reach too far up for that.
    let keyAt = -1e9, keyPlace = [12, 84];
    const keyWhere = () => {
      const t = performance.now();
      if (t - keyAt < 300) return keyPlace;
      keyAt = t;
      const h = body.getBoundingClientRect(), box = (q) => { const e = $(q, body), r = e && e.getBoundingClientRect(); return r && r.width ? r : null; }, now = NOWM ? box(".now-panel") : null, cards = box(".hso-side");
      const x = now && now.bottom > h.bottom - 150 ? now.right - h.left + 10 : 12;
      keyPlace = !cards || cards.left - h.left > x + 180 || cards.top > h.bottom - 84 ? [x, 84] : cards.top - h.top > 280 ? [x, h.bottom - cards.top + 8] : null;
      return keyPlace;
    };
    // the view, and its time bar
    const scene = window.HSOView({
      root: body, S, stars, orbit: D.ctx.orbit, omni: D.ctx.omni, clock, stamp: (t) => `${clock(t).slice(0, 5)} UTC`, ...viewOpts(),
      ...(APP && LIVE ? { ground: { span: () => [T0 + ev.span[0] * 1000, T0 + ev.span[1] * 1000], key: keyWhere } } : {}),        // GROUND: js/ground.js and js/airsky.js
      ...liveClicks((k) => open(k, pinAt(scene.time)), body, () => scene, S, { span: ev.span, move: (t) => { stop(); setTime(t, true); } }),
      onMMS: (n, t) => open(n, pinAt(t)),
      onOther: (name, t) => {
        if (name === "Sun" && LIVE && window.CORONA) { sunClicked(t); return true; }
        if (NOWM) { const k = representative(name); if (k && nowOK(k)) open(k, pinAt(t)); else nowNote(name); return true; }
        const key = representative(name);
        // live: a craft that is drawn but has no window here says so; the view's own fallback names the old demo's three craft
        if (!key && LIVE) { scene.say(`${name}'s data window is in the Helios app. Helios Live draws its position and orbit only, for now.`); return true; }
        if (!key) return false;
        open(key, pinAt(t));
        if (!LIVE && name !== CRAFT[key].name && key !== "sdo") scene.say(`${name}'s data are in Helios; the demo opens ${CRAFT[key].name}, its ${key === "tha" ? "THEMIS" : "Cluster"} example.`);
        return true;
      },
    });
    if (APP) viewOptions(body, scene);
    const tb = $(".hso-time", root), slider = $(".ht-slider", tb), stampEl = $(".ht-stamp", tb), playBtn = $(".ht-play", tb), speedBtn = $(".ht-speed", tb);
    // The bar holds two hours either side of the moment. The present's strip of time runs further (js/now-globe.js), and the other views keep the
    // time it was left at: the bar then holds two hours either side of that, until the way back to the present.
    let bar = null;
    const barTo = (span) => { if (bar && bar[0] === span[0]) return; bar = span; slider.min = bar[0]; slider.max = bar[1]; };
    barTo(ev.span);
    const homeMark = $(".ht-home", tb) || document.createElement("i");   // the chosen moment on the slider (Helios's chevron)
    const setTime = (t, scrub) => {
      scrubbed = scrub;
      scene.setTime(t);
      const half = (ev.span[1] - ev.span[0]) / 2;
      if (t >= ev.span[0] && t <= ev.span[1]) barTo(ev.span); else if (t < bar[0] || t > bar[1]) barTo([t - half, t + half]);
      slider.value = t;
      const at = (home() - bar[0]) / (bar[1] - bar[0]);
      homeMark.style.setProperty("--at", at.toFixed(4)); homeMark.hidden = at < 0 || at > 1;
      const st = stamp(t), cut = st.lastIndexOf(" · ");
      stampEl.innerHTML = `<span class="d">${st.slice(0, cut + 3)}</span>${st.slice(cut + 3)}`;
      const said = stampEl.textContent; if (slider.getAttribute("aria-valuetext") !== said) slider.setAttribute("aria-valuetext", said);
      for (const W of wins) if (W.onTime && !W.el.hidden) W.onTime(t, scrub);
      if (NOWM) window.dispatchEvent(new CustomEvent("hso-time", { detail: { t, scrub } }));
    };
    let speed = 600, playing = null, speedPicked = false;
    // The LEO view plays at 60× until the reader picks a speed (2026-12-18): UCalgary's limit of 3 requests a second keeps
    // every camera's hourly montage supplied at 60×, and only about 16 cameras at 600× (LeoSky.playLimit). Other views keep 600×.
    const setSpeed = (v) => { speed = v; ($("span", speedBtn) || speedBtn).textContent = `${speed}×`; if (playing && scene.setPlaying) scene.setPlaying(true, speed); };
    const autoSpeed = () => { const want = scene.rung === "leo" ? 60 : 600; if (!speedPicked && speed !== want) setSpeed(want); };
    window.addEventListener("hso-rung", () => setTimeout(autoSpeed, 0));
    // the view is told too: while playing, the LEO sky draws montage tiles and fetches the next hour ahead
    const stop = () => { playing = null; playBtn.classList.remove("on"); playBtn.setAttribute("aria-label", "Play"); if (scene.setPlaying) scene.setPlaying(false); };
    slider.addEventListener("input", () => { stop(); setTime(+slider.value, true); });
    // the arrow keys step a minute, or ten with Shift; Page Up and Page Down ten (a second at a time, four hours took 14,400 presses)
    slider.addEventListener("keydown", (e) => {
      const n = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
      if (!n || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault(); stop();
      setTime(clamp(Math.round(scene.time / 60 + n * (e.shiftKey && Math.abs(n) === 1 ? 10 : 1)) * 60, bar[0], bar[1]), true);
    });
    playBtn.addEventListener("click", () => {
      if (playing) return stop();
      autoSpeed();
      let t = scene.time >= bar[1] - 1 ? bar[0] : scene.time, last = performance.now();
      const me = {};
      playing = me; playBtn.classList.add("on"); playBtn.setAttribute("aria-label", "Pause");
      if (scene.setPlaying) scene.setPlaying(true, speed);
      const step = (now) => {
        if (playing !== me) return;
        // a frame's time can be from before the click, or before the last frame's: played, it ran the clock back
        if (now <= last) { requestAnimationFrame(step); return; }
        t = Math.min(bar[1], t + speed * (now - last) / 1000); last = now;
        setTime(t, true);
        if (t >= bar[1]) return stop();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    // the speeds in a menu, as Helios's: the one that plays is checked
    const rates = $(".ht-rate .hp-menu", tb) || document.createElement("span");
    const ratesOpen = (on) => {
      if (on) rates.innerHTML = [10, 60, 600].map(v => `<button type="button" role="menuitemradio" data-rate="${v}" aria-checked="${v === speed}">${v}×</button>`).join("");
      rates.hidden = !on; speedBtn.setAttribute("aria-expanded", String(on));
    };
    speedBtn.addEventListener("click", () => ratesOpen(rates.hidden));
    rates.addEventListener("click", (e) => { const b = e.target.closest("[data-rate]"); if (!b) return; speedPicked = true; setSpeed(+b.dataset.rate); ratesOpen(false); speedBtn.focus(); });
    document.addEventListener("pointerdown", (e) => { if (!rates.hidden && !e.target.closest(".ht-rate")) HsoDevice.after(e, () => ratesOpen(false)); }, true);
    tb.addEventListener("keydown", (e) => { if (e.key === "Escape" && !rates.hidden) { e.stopPropagation(); ratesOpen(false); speedBtn.focus(); } });
    $(".ht-event", tb).addEventListener("click", () => { stop(); setTime(home(), false); });
    setTime(home(), false);
    // what of the address could not be followed, said once and together: the time here, the ground stations' codes below
    const unread = [], tellUnread = (s) => { unread.push(s); scene.say(unread.join(" "), 9000); };
    if (window.HSO_BADT) tellUnread(`The time in the address could not be read. This is the ${NOWM ? "present" : "default moment"}.`);
    try { if (sessionStorage.getItem("helios-live-no-now")) { sessionStorage.removeItem("helios-live-no-now"); tellUnread("The present could not be opened, because a part of the page did not load. This is the default moment."); } } catch (e) { /* nothing kept */ }
    if (NOWM) {
      const evBtn = $(".ht-event", tb);
      evBtn.textContent = "NOW"; evBtn.title = "Back to the present, following the clock";
      setInterval(() => { if (!scrubbed && !playing) setTime(home(), false); }, 15000);
    }

    // ── the data windows ──
    const bounds = () => [layer.clientWidth, layer.clientHeight];
    function front(W) { W.el.style.zIndex = ++z; }
    function place(W, r) {
      Object.assign(W.r, r);
      const st = W.el.style;
      st.left = `${W.r.l}px`; st.top = `${W.r.t}px`; st.width = `${W.r.w}px`; st.height = `${W.r.h}px`;
    }
    /** Grow or shrink a window by dw for a side panel, keeping it on the screen. */
    function widen(W, dw) {
      const [bw] = bounds(), w = clamp(W.r.w + dw, 360, bw - 16);
      place(W, { w, l: clamp(W.r.l, 8, Math.max(8, bw - w - 8)) });
      W.redraw();
    }
    function spanOf(pinned, wm, S = ev.span) {              // a window's span: ±wm around its moment, inside the data
      if (NOWM && pinned == null && (!S || S === ev.span)) {  // real time: the last 2·wm, ending at the present
        const c = home(), w = Math.max(60, Math.min(2 * wm * 60, c - ev.span[0]));
        return [c - w, c];
      }
      const c = pinned ?? ev.crossing, [S0, S1] = S || ev.span, h = Math.min(wm * 60, (S1 - S0) / 2);
      const a = clamp(c - h, S0, S1 - 2 * h);
      return [a, a + 2 * h];
    }
    /** The app's address names the windows open on the moment (not the pinned ones). */
    function syncURL() {
      if (!APP) return;
      const u = new URL(location.href), keys = [...new Set(wins.filter(w => w.pinned == null).map(w => w.want))];
      if (keys.length) u.searchParams.set("open", keys.join(",")); else u.searchParams.delete("open");
      history.replaceState(null, "", u);
    }
    function close(W) {
      clearInterval(W.timer); if (W.destroy) W.destroy();
      W.el.remove(); W.pill?.remove();
      wins.splice(wins.indexOf(W), 1);
      if (LIVE) splitHandle();
      syncURL();
    }
    /** A button pressed by the keyboard (a click without a pointer) that goes away with its window: the keyboard's place goes on to what is there instead, not to the top of the page. */
    const onward = (e, to) => { if (e.detail === 0 && to) to.focus({ preventScroll: true }); };
    const nameOf = (k) => winMeta(k).name;
    function minimize(W) {
      W.el.hidden = true;
      const p = document.createElement("button");
      p.className = "dock-pill"; p.style.setProperty("--c", winMeta(W.n || W.want).col);
      p.innerHTML = `<i class="sw"></i>${nameOf(W.n || W.want)}${W.pinned != null ? ` · ${clock(W.pinned).slice(0, 5)}` : ""}`;
      p.setAttribute("aria-label", `Restore the ${nameOf(W.n || W.want)} window`);
      p.addEventListener("click", (e) => { restore(W); onward(e, $(".tl-m", W.el)); });
      dock.appendChild(p); W.pill = p;
    }
    function restore(W) {
      if (!W.el.hidden) return;
      W.el.hidden = false; W.pill?.remove(); W.pill = null;
      front(W); W.redraw();
    }
    // ── edge snapping (live; Helios's FloatingPanel.snaps, as macOS tiles windows): drag a window by its bar to the top
    //    edge to fill the screen, to a side for that half, into a corner for that quarter; the tile is outlined while
    //    dragging; dragging it out gives back the size it had; a handle in the seam of two halves moves both ──
    const SNAP_E = 14, SNAP_CORNER = 90, GAP = 8;
    const snapEl = LIVE ? Object.assign(document.createElement("div"), { className: "snap-preview", hidden: true }) : null;
    const splitEl = LIVE ? Object.assign(document.createElement("div"), { className: "snap-split", hidden: true, title: "Drag to share the width between the two windows" }) : null;
    if (LIVE) { layer.appendChild(snapEl); layer.appendChild(splitEl); }
    function snapZone(px, py) {
      const [bw, bh] = bounds(), top = py <= SNAP_E, left = px <= SNAP_E, right = px >= bw - SNAP_E;
      if (left || right) {
        if (py <= SNAP_CORNER) return left ? "topLeft" : "topRight";
        if (py >= bh - SNAP_CORNER) return left ? "bottomLeft" : "bottomRight";
        return left ? "left" : "right";
      }
      return top ? "full" : null;
    }
    function snapRect(z, self) {
      const [bw, bh] = bounds(), W2 = (bw - 3 * GAP) / 2, H2 = (bh - 3 * GAP) / 2;
      if (z === "left" || z === "right") {                 // a half beside a window tiled on the other side takes the room it leaves
        const o = wins.find(w => w !== self && !w.el.hidden && w.snap === (z === "left" ? "right" : "left"));
        if (o) return z === "left" ? { l: GAP, t: GAP, w: Math.max(360, o.r.l - 2 * GAP), h: bh - 2 * GAP }
                                   : { l: o.r.l + o.r.w + GAP, t: GAP, w: Math.max(360, bw - o.r.l - o.r.w - 2 * GAP), h: bh - 2 * GAP };
      }
      return { full: { l: GAP, t: GAP, w: bw - 2 * GAP, h: bh - 2 * GAP }, left: { l: GAP, t: GAP, w: W2, h: bh - 2 * GAP }, right: { l: 2 * GAP + W2, t: GAP, w: W2, h: bh - 2 * GAP },
               topLeft: { l: GAP, t: GAP, w: W2, h: H2 }, topRight: { l: 2 * GAP + W2, t: GAP, w: W2, h: H2 },
               bottomLeft: { l: GAP, t: 2 * GAP + H2, w: W2, h: H2 }, bottomRight: { l: 2 * GAP + W2, t: 2 * GAP + H2, w: W2, h: H2 } }[z];
    }
    function preview(z, self) {
      if (!snapEl) return;
      snapEl.hidden = !z;
      if (!z) return;
      const r = snapRect(z, self);
      Object.assign(snapEl.style, { left: `${r.l}px`, top: `${r.t}px`, width: `${r.w}px`, height: `${r.h}px` });
    }
    /** The handle between a window tiled left and one tiled right. */
    function splitHandle() {
      if (!splitEl) return;
      const L = wins.find(w => !w.el.hidden && w.snap === "left"), R = wins.find(w => !w.el.hidden && w.snap === "right");
      splitEl.hidden = !(L && R);
      if (!L || !R) return;
      const x = (L.r.l + L.r.w + R.r.l) / 2;
      Object.assign(splitEl.style, { left: `${x - 4}px`, top: `${Math.max(L.r.t, R.r.t)}px`, height: `${Math.min(L.r.h, R.r.h)}px`, zIndex: String(z + 1) });
    }
    if (splitEl) splitEl.addEventListener("pointerdown", (e) => {
      const L = wins.find(w => !w.el.hidden && w.snap === "left"), R = wins.find(w => !w.el.hidden && w.snap === "right");
      if (!L || !R) return;
      e.preventDefault(); splitEl.setPointerCapture(e.pointerId); splitEl.classList.add("on");
      const x0 = layer.getBoundingClientRect().left;
      const move = (e2) => {
        const [bw] = bounds(), x = clamp(e2.clientX - x0, GAP + 360 + GAP / 2, bw - GAP - 360 - GAP / 2);
        place(L, { w: x - GAP / 2 - L.r.l }); place(R, { l: x + GAP / 2, w: bw - GAP - (x + GAP / 2) });
        splitHandle();
      };
      const up = () => { splitEl.classList.remove("on"); L.redraw(); R.redraw(); splitEl.removeEventListener("pointermove", move); splitEl.removeEventListener("pointerup", up); splitEl.removeEventListener("pointercancel", up); };
      splitEl.addEventListener("pointermove", move); splitEl.addEventListener("pointerup", up); splitEl.addEventListener("pointercancel", up);
    });
    /** Real time has no archive data to window: say what there is instead of opening an empty window. */
    function nowNote(n) {
      const nm = Object.hasOwn(CRAFT, n) ? CRAFT[n].name : String(n);
      scene.say(typeof n === "number" ? `${nm}: no science data exist for the present. MMS Level 2 files reach the archives weeks after the day; its position here is SSCWeb's predicted orbit. Pick a past moment for its data.`
        : n === "idx" ? "Geomagnetic indices: the real-time Kp and NOAA's scales are in the Now panel. OMNI's indices follow by days to weeks."
        : `${nm}: its archive data are not available in real time. In this mode GOES, SDO, SOLAR-1, IMAP, MRO and the Mars rovers open their data; the rest show positions. Pick a past moment for its data.`, 7000);
    }
    /** Real time: GOES (SWPC's feeds through LaTiS, minutes behind), SDO (its latest frames), SOLAR-1 and IMAP (NOAA's
     *  real-time feed), and the Mars rovers' latest sols and MRO's HiRISE list have data for the present. */
    const nowOK = (n) => n === "sdo" || n === "corona" || n === "solar1" || n === "imap" || MARS_WIN.has(n) || (Object.hasOwn(CRAFT, n) && CRAFT[n].mission === "goes");
    /** A click on the Sun (2026-12-17): SDO's window at the left and the Coronagraphs window at the right, the Sun
     *  between them; on the Sun view the coronagraph discs go on and the view turns to them (the View panel's "Corona
     *  framing"). A window already open stays where it is. */
    function sunClicked(t) {
      const [bw, bh] = bounds(), w = clamp(Math.round(bw * 0.3), 340, 540), h = Math.min(w + 104, bh - 16), top = clamp(Math.round((bh - h) / 2), 8, Math.max(8, bh - h - 8));
      const pin = pinAt(t), has = (k, p) => wins.some(x => (x.n || x.want) === k && x.pinned === p);
      const narrow = bw < 2 * w + 40;                        // a phone: the two cascade as any windows do
      // the Coronagraphs window clears the CME and coronagraph cards at the lower right: beside them where the view is
      // wide enough to leave the Sun in sight, else above them as far as it fits
      const sd = $(".hso-side", body), shown = sd && !sd.hidden, lr = layer.getBoundingClientRect();
      const beside = shown && bw - 2 * w - sd.getBoundingClientRect().width - 48 >= 420;
      // no room beside them: the cards fold to their titles, so the window covers neither
      if (shown && !beside && !narrow && !has("corona", null)) window.dispatchEvent(new CustomEvent("hso-side-tuck"));
      const q = shown ? sd.getBoundingClientRect() : null;
      const cl = beside ? q.left - lr.left - w - 12 : Math.max(12, bw - w - 12);
      const ct = q && !beside ? clamp(Math.round(q.top - lr.top - h - 8), 8, top) : top;
      open("corona", null, has("corona", null) || narrow ? null : { l: cl, t: ct, w, h });
      const from = pastWords(bw);                            // (beside the present's words, where the two windows leave some of the figure free)
      open("sdo", pin, has("sdo", pin) || narrow ? null : { l: from && from + w + 60 <= cl ? from : 12, t: top, w, h });
      window.dispatchEvent(new CustomEvent("hso-sun-click"));
    }
    // the Coronagraphs card's "Open as pictures"
    window.addEventListener("hso-open", (e) => { if (e.detail === "corona" && window.CORONA) open("corona"); });
    /** Where the present's words at the left end: its panel, its sentence and its lines (js/now-globe.js). What lies across the foot of a phone does not
     *  count. 0 without them. */
    function pastWords(bw) {
      const L = layer.getBoundingClientRect(), ends = (s) => [...body.querySelectorAll(s)].map(e => e.getBoundingClientRect()).filter(q => q.width && q.right > L.left && q.right - L.left < bw / 2).map(q => q.right - L.left);
      const right = !NOWM ? [] : ends(".now-panel, .ng-rows, .ng-top, .ng-edge");   // (the tab that puts them away stands at their right edge, and alone there while they are away)
      return right.length ? Math.max(...right) + 10 : 0;
    }
    /** The words are back at the left (they had been put away to the side): a window that was opened in their place meanwhile, and that nobody has moved, goes beside them. */
    window.addEventListener("hso-words", () => {
      const [bw] = bounds(), from = pastWords(bw), Q = wins.filter(W => !W.max && !W.snap && from > W.r.l && W.came === `${W.r.l} ${W.r.t}`), step = from - Math.min(...Q.map(W => W.r.l));   // (by one step, all of them: two that came one behind the other would else lie exactly on each other)
      for (const W of Q) { const l = Math.min(W.r.l + step, bw - W.r.w - 8); if (l > W.r.l) { place(W, { l }); W.came = `${l} ${W.r.t}`; } }
    });
    function open(n, pinned = null, rect = null) {
      if (NOWM && !nowOK(n)) { nowNote(n); return null; }
      const same = wins.find(w => (w.n || w.want) === n && w.pinned === pinned);
      if (same) { restore(same); front(same); if (rect) { place(same, rect); same.redraw(); } return same; }
      if (window.HSO_ASK && window.HSO_ASK(() => open(n, pinned, rect))) return null;   // (a phone, at a past moment: js/app-page.js asks first)
      const el = document.createElement("div");
      el.setAttribute("role", "dialog");
      layer.appendChild(el);
      const st = { wm: 30 };
      const W = n === "sdo"
        ? SunWindow({ el, pinned, now: NOWM, time: () => scene.time, scrubbed: () => scrubbed, span: () => ev.span })
        : n === "corona" ? CoronaWindow({ el, scene: () => scene })
        : MARS_WIN.has(n) ? MarsWindow({ el, pinned, time: () => scene.time, scene: () => scene }, n)
        : DataWindow(D, n, {
          el, S, pinned, span: () => spanOf(pinned, st.wm), moment: () => pinned ?? (NOWM ? home() : ev.crossing), widen: (w, dw) => widen(w, dw),
          setRange: (w, m) => { if (!w.view.span) st.wm = m; const [a, b] = spanOf(pinned, m, w.view.span); w.app.fullBurst = false; w.app.home = [a, b]; w.app.setFocus(a, b); },
        });
      Object.assign(W, { want: n, pinned, r: {}, max: null, pill: null });
      // real time: a window fetches again while it is on screen — GOES every two minutes (SWPC's feeds move by the minute),
      // SOLAR-1 and IMAP every ten (NOAA's day-long real-time files are 2–3 MB each)
      if (NOWM && pinned == null && n !== "sdo" && n !== "corona" && !MARS_WIN.has(n)) W.timer = setInterval(() => { if (!W.el.hidden && !document.hidden) W.reload(); }, CRAFT[n].mission === "l1" ? 600e3 : 120e3);
      wins.push(W);
      syncURL();
      // where it opens: the app's cascade, inside the screen
      const [bw, all] = bounds(), k = (wins.length - 1) % 6;
      // (its foot stands over the time bar, so the play button and the slider stay in reach, where the screen has the room)
      const tb = $(".hso-time", root), over = tb && tb.offsetHeight ? tb.getBoundingClientRect().top - layer.getBoundingClientRect().top : all;
      const bh = LIVE && over >= 400 ? Math.min(all, over) : all;
      const w = Math.min(540, bw - 16), h = Math.min(n === "sdo" || n === "corona" ? w + 104 : MARS_WIN.has(n) ? w + 140 : 752, bh - 16);
      let l0 = 55 + 44 * k;
      if (NOWM) {                                            // real time: beside the Now panel, which floats above the windows
        const from = pastWords(bw);
        if (from) l0 = Math.max(l0, from + 44 * k);
      }
      place(W, rect || { l: clamp(l0, 8, bw - w - 8), t: clamp(Math.max(430 + 44 * k - h / 2 - 36, 8), 8, bh - h - 8), w, h });
      W.came = `${W.r.l} ${W.r.t}`;
      front(W);
      // drag the bar to move, the corner to resize; the traffic lights
      const bar = $(".fw-bar", el);
      el.addEventListener("pointerdown", () => front(W));
      bar.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest("button, input, .pick-menu")) return;
        const s = { x: e.clientX, y: e.clientY, l: W.r.l, t: W.r.t };
        bar.setPointerCapture(e.pointerId); bar.classList.add("dragging");
        let zone = null, out = false;
        const move = (e2) => {
          const [bw2, bh2] = bounds(), R = layer.getBoundingClientRect();
          if (LIVE && W.snap && !out && Math.hypot(e2.clientX - s.x, e2.clientY - s.y) > 4) {
            // out of the tile: the size it had before, the point under the cursor kept under it
            out = true;
            const fx = (s.x - R.left - W.r.l) / W.r.w, pre = W.preSnap || { w: W.r.w, h: W.r.h };
            s.l = s.x - R.left - fx * pre.w;
            place(W, { w: pre.w, h: pre.h }); W.snap = null; W.preSnap = null; W.redraw(); splitHandle();
          }
          place(W, { l: clamp(s.l + e2.clientX - s.x, 90 - W.r.w, bw2 - 90), t: clamp(s.t + e2.clientY - s.y, 0, bh2 - 34) });
          W.max = null;
          if (LIVE) { const z = snapZone(e2.clientX - R.left, e2.clientY - R.top); if (z !== zone) { zone = z; preview(z, W); } }
        };
        const up = () => {
          bar.classList.remove("dragging"); bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", up); bar.removeEventListener("pointercancel", up);
          if (!LIVE) return;
          preview(null);
          if (zone) { if (!W.snap) W.preSnap = { w: W.r.w, h: W.r.h }; W.snap = zone; place(W, snapRect(zone, W)); W.redraw(); }
          splitHandle();
        };
        bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up); bar.addEventListener("pointercancel", up);
      });
      const grip = $(".fw-grip", el);
      grip.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        const s = { x: e.clientX, y: e.clientY, w: W.r.w, h: W.r.h };
        grip.setPointerCapture(e.pointerId);
        const move = (e2) => {
          const [bw2, bh2] = bounds();
          place(W, { w: clamp(s.w + e2.clientX - s.x, 360, bw2 - W.r.l), h: clamp(s.h + e2.clientY - s.y, 300, bh2 - W.r.t) });
          W.max = null; W.snap = null; W.preSnap = null; W.redraw(); splitHandle();
        };
        const up = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up); };
        grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
      });
      $(".tl-c", el).addEventListener("click", (e) => {
        close(W);
        const next = wins.filter(w => !w.el.hidden).sort((a, b) => b.el.style.zIndex - a.el.style.zIndex)[0];      // the window on top now, or the button of the view
        onward(e, next ? $(".tl-c", next.el) : [...document.querySelectorAll(".hso-row.rungs .on")].find(b => b.checkVisibility()));
      });
      $(".tl-m", el).addEventListener("click", (e) => { minimize(W); onward(e, W.pill); });
      const solo_ = LIVE && n !== "sdo" && n !== "corona" && !MARS_WIN.has(n);   // the SDO, Coronagraphs and Mars imagery windows fill the screen instead (no tab of their own)
      if (solo_) { const z_ = $(".tl-z", el); z_.setAttribute("aria-label", "Open in a new tab"); z_.title = "Open this window in a tab of its own (drag the bar to the top edge to fill the screen)"; }
      $(".tl-z", el).addEventListener("click", () => {
        if (solo_) return openSolo(W);
        const [bw2, bh2] = bounds();
        if (W.max) { place(W, W.max); W.max = null; } else { W.max = { ...W.r }; place(W, { l: 8, t: 8, w: bw2 - 16, h: bh2 - 16 }); }
        W.redraw();
      });
      return W;
    }

    // ── Compare: +1 opens the next probe beside the open windows, 1–4 opens all four side by side ──
    $(".cmp-plus", root).addEventListener("click", () => {
      const open_ = wins.filter(w => w.pinned === null);
      const n = [1, 2, 3, 4].find(k => !open_.some(w => (w.n || w.want) === k));
      if (!n) return;
      const last = open_[open_.length - 1], [bw] = bounds();
      if (last && last.r.l + 2 * last.r.w + 8 <= bw - 8) open(n, null, { l: last.r.l + last.r.w + 8, t: last.r.t, w: last.r.w, h: last.r.h });
      else open(n);
    });
    $(".cmp-all", root).addEventListener("click", () => {
      const [bw, bh] = bounds(), cols = bw >= 1000 ? 4 : 2, rows = 4 / cols;
      const w = (bw - 16 - (cols - 1) * 8) / cols, h = Math.min(752, (bh - 16 - (rows - 1) * 8) / rows), t0 = cols === 4 ? Math.max(8, (bh - h) / 2) : 8;
      [1, 2, 3, 4].forEach((n, i) => open(n, null, { l: 8 + (i % cols) * (w + 8), t: t0 + Math.floor(i / cols) * (h + 8), w, h }));
    });

    // keep the windows on the screen when it changes size, and the full-screen switch
    new ResizeObserver(() => {
      const [bw, bh] = bounds();
      for (const W of wins) {
        if (W.max) { place(W, { l: 8, t: 8, w: bw - 16, h: bh - 16 }); W.redraw(); continue; }
        if (W.snap) { place(W, snapRect(W.snap, W)); W.redraw(); continue; }
        place(W, { l: clamp(W.r.l, 90 - W.r.w, Math.max(8, bw - 90)), t: clamp(W.r.t, 0, Math.max(0, bh - 34)) });
      }
    }).observe(layer);
    // hso.html#crescent=mms2 (or mms3) opens that probe's window set up at Burch et al.'s crescent (W.crescent)
    function fromHash() {
      const link = /crescent=mms([23])/.exec(location.hash);
      if (!link) return;
      const W = open(+link[1]);
      if (!W) return;
      W.ready.then(() => W.crescent()).then(() => { if (/tools/.test(location.hash)) W.openTools("analysis"); });   // #crescent=mms2&tools also opens the tools
      setTimeout(() => { root.scrollIntoView({ block: "start" }); $("#head")?.classList.add("hidden"); }, 300);   // the header would cover the windows' bars
    }
    fromHash();
    window.addEventListener("hashchange", fromHash);
    const fs = $(".stage-fs", root);
    if (!document.fullscreenEnabled) fs.hidden = true;
    fs.addEventListener("click", () => { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen().catch(() => {}); });
    document.addEventListener("fullscreenchange", () => {
      const on = document.fullscreenElement === root;
      fs.classList.toggle("on", on); fs.setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
    });
    if (APP) {                                             // the screen its address describes: #rung=…, ?open=1,thd
      const RUNG = /rung=(leo|mag|moon|l1|sun|mercury|mars|jupiter|interstellar)/, rg = RUNG.exec(location.hash);
      if (rg && rg[1] !== "mag") scene.setRung(rg[1]);
      else if (!rg && ((NOWM && window.NOW_GLOBE) || (LENS_ASKED && LENS_ASKED !== "none" && scene.weather) || (scene.weather && WeatherCard.fromLink(location.search)) || (scene.nature && NatureCard.fromLink(location.search)) || (scene.iono && IonoCard.fromLink(location.search)) || (scene.satellites && SatellitesCard.fromLink(location.search)))) scene.setRung("leo");        // the present opens on the globe (js/now-globe.js), and so does an address that names the weather or the ionosphere
      // what the picture shows, for a screen reader (app.html's own words are the magnetosphere's)
      const picture = root.querySelector("canvas[aria-label]"), first = picture && picture.getAttribute("aria-label"), SHOWS = {
        leo: () => `Helios's HSO view near Earth: the globe by day and night, ${scene.views.oval ? "the model aurora oval, " : ""}${scene.views.cams !== false ? "the light in the ground cameras' pictures, " : ""}and the spacecraft in low orbits`,   // (a lens puts the aurora and the cameras away)
        moon: "Helios's HSO view out to the Moon: the Moon's orbit, the modeled magnetotail, and the spacecraft there",
        l1: "Helios's HSO view out to L1: the solar wind monitors between the Sun and Earth",
        sun: "Helios's HSO view of the inner solar system: the Sun, the planets and the missions among them",
        mercury: "Helios's HSO view at Mercury: the planet, its modeled magnetosphere and the orbits there",
        mars: "Helios's HSO view at Mars: the planet, its modeled boundaries and the spacecraft there",
        jupiter: "Helios's HSO view at Jupiter: the planet, its modeled magnetosphere, the large moons and Juno",
        interstellar: "Helios's HSO view of the outer heliosphere: the modeled boundaries, the Voyagers and New Horizons" };
      const tell = () => { const w = scene.rung === "leo" && scene.weatherInfo(), n = scene.rung === "leo" && scene.ionoInfo(), s = scene.rung === "leo" && scene.satellitesInfo(); if (picture) picture.setAttribute("aria-label", (scene.rung === "leo" ? SHOWS.leo() : SHOWS[scene.rung] || first) + (w ? `. Over it ${{ wind: `the wind ${w.level.at}`, clouds: "the clouds", both: `the wind ${w.level.at} and the clouds` }[w.mode]} of a forecast model` : "") + (scene.rung === "leo" && scene.nature ? NatureCard.spoken(scene.natureInfo()) : "") + (n ? `. Over it a model's map: ${n.scale ? n.scale.name : "the ionosphere"}` : "") + (s && !s.far ? `. Above it ${{ named: "satellites in low orbit", starlink: "Starlink's satellites", both: "satellites in low orbit and Starlink's" }[s.mode]}` : "")); };
      for (const e of ["hso-rung", "hso-weather", "hso-nature", "hso-iono", "hso-satellites", "hso-layers"]) window.addEventListener(e, tell); tell();
      // an address edited or pasted with another #rung= changes the view (it only changed on a full reload before)
      window.addEventListener("hashchange", () => { const h = RUNG.exec(location.hash); if (h && h[1] !== scene.rung) scene.setRung(h[1]); });
      for (const k of (new URLSearchParams(location.search).get("open") || "").split(",").filter(Boolean).slice(0, 6)) {
        const key = keyOf(k);
        if (typeof key === "number" && D.m.event.noMMS) continue;   // before MMS: no MMS windows
        if (hasWindow(key)) open(key);
      }
      // ?keogram=<site>: a click on a keogram beyond the loaded timeline moved the page's time; its window opens again
      // (Helios keeps the window when it loads a track around that instant). Read once, then taken off the address.
      // ?keogram=atha or atha:trexRGB (the camera that was picked).
      const kq = new URLSearchParams(location.search).get("keogram"), [kCode, kCam] = (kq || "").split(":");
      const kSite = LIVE && kq && (S.asi || []).find(x => x.code === kCode.toLowerCase());
      if (kq) { const u = new URL(location.href); u.searchParams.delete("keogram"); history.replaceState(history.state, "", u); }
      if (kSite) keogramPanel(body, scene, kSite, S, { span: ev.span, move: (t) => { stop(); setTime(t, true); } }, kCam);
      else if (LIVE && kq && (S.asi || []).length) tellUnread(`There is no ground camera with the code ${codeSaid(kCode)} at this time.`);
      // GROUND: ?magnetometer=CMO, the same for a magnetometer's window
      const gq = (new URLSearchParams(location.search).get("magnetometer") || "").toUpperCase();
      if (gq) { const u = new URL(location.href); u.searchParams.delete("magnetometer"); history.replaceState(history.state, "", u); }
      if (gq && scene.ground && scene.ground.stationOf(gq) && !scene.ground.on) { const b = $('[data-ground="mag"]', root); if (b) b.click(); }   // (an address someone was given: the card is off)
      if (gq && scene.ground && scene.ground.on && scene.ground.stationOf(gq)) magnetometerPanel(body, scene, gq, { span: ev.span, move: (t) => { stop(); setTime(t, true); } });
      else if (gq && scene.ground && !scene.ground.stationOf(gq)) tellUnread(`There is no magnetometer with the code ${codeSaid(gq)}.`);
    }
    if (D.m.event.noMMS) {                                 // before MMS: no MMS to click or compare; the other missions answer
      const cmp = $(".hso-compare", root); if (cmp) cmp.style.display = "none";
    }
    if (NOWM) { const cmp = $(".hso-compare", root); if (cmp) cmp.style.display = "none"; }   // no MMS windows in real time
    // the drawn view: at the present hso-now.js and now-globe.js read it and steer its clock; of a past moment it is there for the checks (tools/)
    if (LIVE && APP) window.HSO_STAGE = { scene, S, stars, get scrubbed() { return scrubbed; }, home: () => { stop(); setTime(home(), false); },
                                          setTime: (t) => { stop(); setTime(t, true); }, epoch: T0 };
    if (window.StageWait) StageWait.leave(() => scene.earthDisc);  // the globe of the wait goes to the Earth's place
    root.classList.add("ready");
  }

  // ───────────────────────── the workspace ─────────────────────────
  /** The Mars rung's MAVEN: SPICE's MSO position (km, rounded to three figures in the archive) and altitude above the
   *  areoid (km) from MAVEN's in-situ key parameters, over [a, b] (ms), through hso-live.js's queue, relay and cache.
   *  Checked against CDAWeb's HAPI info on 2026-11-27: MVN_INSITU_KP-4SEC, 4 s below 500 km and 8 s above, to 2025-12-05. */
  function mavenTrack(a, b) {
    return SRC.hapi("MVN_INSITU_KP-4SEC", ["SPICE_spacecraft_MSO", "SPICE_spacecraft_altitude"], a, b, "MAVEN position (MSO)")
      .then((r) => ({ n: r.n, t: Array.from(r.t, (s) => T0 + s * 1000), cols: r.cols }));
  }
  /** The Mercury rung's MESSENGER in orbit: the PDS trajectory in MSO (R_M = 2440 km, 60 s) from CDPP/AMDA's HAPI server
   *  (dataset `id`, parameter `param`) over [a, b] (ms), through hso-live.js's queue and cache. */
  function messengerTrack(id, param, a, b) {
    return SRC.amda(id, param, a, b, "MESSENGER position (MSO)").then((r) => ({ n: r.n, t: Array.from(r.t, (s) => T0 + s * 1000), cols: r.cols }));
  }
  /** What the HSO view needs beyond the scene: the live page has no SDO map yet, and its own day. */
  /** Live: the images the Sun rung's globe is built from (hsoview.js sunGlobe) — AIA 193 Å, Helioviewer's renders (the
   *  SDO window's source) at 4.8″ a pixel. Seven, as Helios takes them (SunSurface.frameTimes): the moment, then six on
   *  a fixed grid every 27.2753/6 days back through the rotation before it, so nearby moments share them. For each the
   *  view asks which exposure is nearest (`ask`), takes none farther than half a grid step (`reach`, Helios's
   *  SunFrameCache.reachDays), and turns the picture by the exposure's own time. The first of `sources` with an
   *  exposure near the moment is taken: SOHO EIT stands in where SDO has none, as in Helios. Helioviewer
   *  scales every render to the Sun as seen from 1 au: the disc's radius is 959.63″/4.8 = 199.9 px whatever the date
   *  (measured 2026-11-27 on HMI renders at perihelion and aphelion). The present uses the latest image. */
  let sunAsker = null;
  function sunDisc() {
    const ms = SRC.now ? Date.now() - 20 * 60e3 : SRC.at, step = 27.2753 / 6 * 864e5, grid = Math.floor(ms / step) * step, times = [ms];
    for (let k = 0; k < 6; k++) if (ms - (grid - k * step) > 6 * 3600e3) times.push(grid - k * step);
    if (times.length < 7) times.push(grid - 6 * step);
    // before SDO (Helioviewer holds AIA from 2010-06-02; a rotation's margin, up to 32 days, so the seven frames are one
    // instrument's): SOHO EIT 195 Å,
    // Helioviewer source 1, the same corona in its own green
    const eit = { hv: 1, label: "SOHO EIT 195 Å" }, aia = { hv: SDO_BY["0193"].hv, label: "SDO 193 Å" }, sources = ms < Date.UTC(2010, 6, 5) ? [eit] : [aia, eit];
    return { times: times.filter(t => t <= Date.now()), sources, ask: (src, t) => (sunAsker = sunAsker || sunLookups()).ask(src.hv, t), url: (src, t) => hvURL(src, t, 512), reach: step / 2, ms, discPx: 959.63 / 4.8, sizePx: 512, label: sources[0].label };
  }
  function viewOpts() {
    const d = new Date(T0 + 7200e3);
    return LIVE ? { sun: null, sunDisc: sunDisc(), belts: "assets/data/belts.json", day: `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`, sky: SRC.sky, leoZoom: true, plainWheel: APP, sunClick: true,
                   epochMs: (t) => T0 + t * 1000, heliosphere: "assets/data/heliosphere.json?v=1", jupiter: "assets/data/jupiter.json?v=1",   // the Interstellar rung (js/heliosphere.js)
                   mars: "assets/data/mars.json?v=1", mavenTrack, mro: "assets/data/mro/", tianwen: "assets/data/tianwen1/", marsJson: SRC.json,   // the Mars rung (js/mars.js)
                   mercury: "assets/data/mercury.json?v=2", ...(SRC.amda ? { messengerTrack } : {}),       // the Mercury rung (js/mercury.js)
                   ...(APP ? { onPreset: (k) => hashSet("view", k), onPass: (k) => window.dispatchEvent(new CustomEvent("hso-pass", { detail: k })), onRung: (k) => { hashSet("rung", k); window.dispatchEvent(new CustomEvent("hso-rung", { detail: k })); } } : {}),
                   feet: { epoch: (t) => T0 + t * 1000, worker: "js/fieldlines.js?v=41" } } : {};
  }
  /** Live: a station's keogram window over the HSO view (js/keogram.js, Helios's KeogramPanel), following the view's time.
   *  `time`: the time machine — its span [s after T0] and move(t); a click on the keogram beyond the span moves the page's
   *  time to that instant (?t=…), as Helios loads a track around it. */
  function keogramPanel(host, scene, site, S, time, picked) {
    if (!window.Keogram) return;
    const kw = window.Keogram.open(host, site, {
      picked,
      now: () => T0 + scene.time * 1000,
      span: time ? () => [T0 + time.span[0] * 1000, T0 + time.span[1] * 1000] : null,
      scrub: time && time.move ? (ms) => time.move((ms - T0) / 1000) : null,
      jump: time && time.move ? (ms, cam) => {
        const u = new URL(location.href);
        u.searchParams.set("t", new Date(Math.round(ms / 1000) * 1000).toISOString().replace(/\.\d+Z$/, "Z"));
        u.searchParams.set("keogram", cam ? `${site.code}:${cam}` : site.code);
        goTo(u);
      } : null,
      lists: S && S.keoLists, listsDay: S && S.asiDay,
    });
    if (scene.ground && kw) window.GroundWindow.underKeogram(kw, site, { layer: scene.ground, now: () => T0 + scene.time * 1000, openRecord: scene.openMagnetometer });   // GROUND: the strip
  }
  /** GROUND, live: a magnetometer's record over the LEO view (js/ground-window.js), following the view's time as the keogram window does. */
  function magnetometerPanel(host, scene, code, time) {
    if (!window.GroundWindow || !scene.ground) return;
    window.GroundWindow.open(host, code, {
      layer: scene.ground, now: () => T0 + scene.time * 1000, span: () => [T0 + time.span[0] * 1000, T0 + time.span[1] * 1000],
      scrub: time.move ? (ms) => time.move((ms - T0) / 1000) : null,
      jump: time.move ? (ms) => {
        const u = new URL(location.href);
        u.searchParams.set("t", new Date(Math.round(ms / 1000) * 1000).toISOString().replace(/\.\d+Z$/, "Z"));
        u.searchParams.set("magnetometer", code);
        goTo(u);
      } : null,
    });
  }
  /** The live view's extra handlers: Earth opens OMNI, an imager its keogram. */
  function liveClicks(openKey, host, getScene, S, time) {
    return LIVE ? { onEarth: () => openKey("idx"), onStation: (site, t, net) => keogramPanel(host, getScene(), site, S, time, net),
                    onMagnetometer: (code) => magnetometerPanel(host, getScene(), code, time) } : {};     // GROUND
  }
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const stamp = (t) => { const d = new Date(T0 + t * 1000); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()} · ${clock(t).slice(0, 5)} UTC`; };

  /** A window alone in its tab: the data window (?solo=<craft>) filling the page, or the HSO screen (?solo=hso). */
  /** A code from the address, as it is said back to the reader: twelve characters of it at most. */
  const codeSaid = (s) => `"${s.length > 12 ? `${s.slice(0, 12)}…` : s}"`;
  const keyOf = (k) => (/^\d$/.test(k) ? +k : k);
  /** Whether `?open=` opens a window for this name, and whether it has a page of its own (?solo=): the Sun's, the coronagraphs' and the Mars pictures'
   *  fill the screen instead. */
  const hasWindow = (key) => (Object.hasOwn(CRAFT, key) && !CRAFT[key].noWindow) || (Object.hasOwn(PANELS, key) && !!window.CORONA);
  const hasPage = (key) => Object.hasOwn(CRAFT, key) && !CRAFT[key].noWindow && key !== "sdo" && !MARS_WIN.has(key);   // (a key from the URL: only the table's own data windows)
  /** ?solo= with a name that has no page of its own, in an address written by hand: the same moment's screen, with that window open on it where there is one. */
  function notAlone() {
    const u = new URL(location.href), open = (u.searchParams.get("open") || "").split(",").filter(k => k && k !== SOLO);
    for (const k of ["solo", "stack", "a", "b", "pin", "nc"]) u.searchParams.delete(k);
    if (hasWindow(keyOf(SOLO))) u.searchParams.set("open", [SOLO, ...open].join(","));
    location.replace(u.toString());
  }
  async function solo(D) {
    const q = new URLSearchParams(location.search), key = keyOf(SOLO);
    document.body.classList.add("solo");
    if (SOLO === "hso") { document.body.classList.add("solo-hso"); return false; }
    if (!hasPage(key)) return false;
    document.body.classList.add("solo-win");
    const el = document.createElement("div");
    el.setAttribute("role", "region");
    el.id = "solo-win";
    document.body.appendChild(el);
    const ev = D.m.event, pin = q.has("pin") ? +q.get("pin") : null;
    const span = () => { const a = +q.get("a"), b = +q.get("b"); return isFinite(a) && isFinite(b) && b > a ? [a, b] : [ev.crossing - 1800, ev.crossing + 1800]; };
    const W = DataWindow(D, key, {
      el, S: null, pinned: pin, span, moment: () => pin ?? ev.crossing, widen: (w) => w.redraw(),
      setRange: (w, m) => { const c = (w.app.a + w.app.b) / 2; w.app.home = [c - m * 60, c + m * 60]; w.app.setFocus(c - m * 60, c + m * 60); },
    });
    Object.assign(W, { want: key, pinned: pin, r: {} });
    $(".tl", el).style.display = "none";
    document.title = `${CRAFT[key].name} · ${new Date(SRC.at).toISOString().slice(0, 16).replace("T", " ")} UTC · Helios live`;
    await W.setCraft(key);
    const stack = (q.get("stack") || "").split(",").filter(k => Object.hasOwn(KINDS, k));
    if (stack.length) { W.dropped = new Set(); W.setStack(stack); }   // (its tools can be open already) these rows and no others, also when more data come
    const [a, b] = span();
    if (!W.spanned || (q.has("a") && q.has("b"))) { W.app.home = [a, b]; W.app.setFocus(a, b); }
    window.addEventListener("resize", () => W.redraw());
    return true;
  }

  /** The reason for a failed load where it is one of ours to tell (no MMS positions at all for the moment). */
  const why = (e) => (/^No MMS positions/.test(e && e.message) ? ` ${e.message}` : "");
  async function start() {
    const root = $("#app");
    if (!root && !APP) return;
    if (APP && SOLO !== null && SOLO !== "hso" && !hasPage(keyOf(SOLO))) return notAlone();
    if (SOLO && SOLO !== "hso") {                          // a data window alone: no scene, no workspace
      let D;
      try { D = await load(); } catch (e) {                  // say why when the reason is known (no MMS ephemeris yet for a recent moment)
        const p = Object.assign(document.createElement("p"), { className: "solo-fail" });
        p.textContent = `The data could not be loaded.${why(e)}`;
        document.body.appendChild(p);
        return;
      }
      if (await solo(D)) return;
    }
    if (SOLO === "hso") document.body.classList.add("solo", "solo-hso");
    // the HSO view's scene (Helios's ephemeris cache for the event) and its stars, fetched alongside MMS1's data
    const sceneData = LIVE ? SRC.scene() : Promise.all([fetch(BASE + "scene.json").then(r => r.json()), fetchBuf("stars.bin")]);
    let D, S = null, stars = null;
    if (APP) {                                             // the HSO screen alone: a craft's data are fetched when its window opens
      try { D = await load(); [S, stars] = await sceneData; Stage(D, S, stars); window.dispatchEvent(new Event("hso-ready")); }
      catch (e) { console.warn(e); $("#stage-loading").innerHTML = `<span class="ld-card" role="alert"><b class="ld-h">The data could not be loaded.</b>${why(e) ? `<span class="ld-sub">${esc(why(e).trim())}</span>` : ""}</span>`; window.dispatchEvent(new CustomEvent("hso-failed", { detail: why(e) })); }
      return;
    }
    try { D = await load(); } catch (e) {
      $("#app-loading").textContent = $("#stage-loading").textContent = LIVE ? `The data could not be loaded.${why(e)}` : "The demo's data could not be loaded.";
      return;
    }
    try { [S, stars] = await sceneData; Stage(D, S, stars); } catch (e) { $("#stage-loading").textContent = "The HSO screen could not load."; }
    try { await loadCraft(D, 1); useCraft(D, 1); } catch (e) { $("#app-loading").textContent = "The demo's data could not be loaded."; return; }
    const ev = D.m.event;
    const app = { a: ev.focus[0], b: ev.focus[1], home: ev.focus.slice(), hover: null, hoverY: null, sel: null };
    let win = null, strip = null, scene = null, todo = new Set();
    const keoTime = { span: ev.span, move: null };          // the keogram window's time machine (its move set with the time bar's)
    const flush = () => {
      if (todo.has("panel")) win.drawNow(); else if (todo.has("over")) win.panel.overlay();
      if (todo.has("strip")) strip.draw();
      todo.clear();
    };
    const schedule = (...k) => { if (!todo.size) requestAnimationFrame(flush); k.forEach(x => todo.add(x)); };
    // the HSO view's time bar: it shows the instant the view draws, and moving it moves the focus window
    const slider = $("#ht-slider"), stampEl = $("#ht-stamp");
    slider.min = ev.span[0]; slider.max = ev.span[1];
    const sceneTime = (t) => {
      if (scene) scene.setTime(t);
      slider.value = t;
      const st = stamp(t), cut = st.lastIndexOf(" · ");
      stampEl.innerHTML = `<span class="d">${st.slice(0, cut + 3)}</span>${st.slice(cut + 3)}`;
      $("#scene-time").textContent = `${clock(t)} UTC`;
    };
    app.setFocus = (a, b) => {
      const [S0, S1] = ev.span, s = clamp(b - a, 2, S1 - S0);
      a = clamp(a, S0, S1 - s); b = a + s;
      app.a = a; app.b = b;
      if (win) win.rangeText();
      schedule("panel", "strip");
      if (app.hover === null) sceneTime((a + b) / 2);
    };
    app.setHover = (t, y) => {
      app.hover = t; app.hoverY = y;
      schedule("over", "strip");
      sceneTime(t === null ? (app.a + app.b) / 2 : t);
    };
    strip = Strip(D, app);
    // the data window: the same window the HSO screen floats, docked beside the view on the workspace's clock
    const winEl = $("#win-panel"), wins = winEl.parentElement;
    win = DataWindow(D, 1, {
      el: winEl, S, app, moment: () => ev.crossing,
      widen: (W) => { wins.classList.toggle("wide", W.extra > 0 || winEl.classList.contains("zoomed")); },
      setRange: (W, m) => { const c = (app.a + app.b) / 2; app.setFocus(c - m * 60, c + m * 60); app.home = [app.a, app.b]; },
      onCraft: (W) => {
        const name = CRAFT[W.n].name;
        $("#tab-craft").textContent = name;
        if (CRAFT[W.n].mission === "mms" && D.n !== W.n) { useCraft(D, W.n); strip.rebuild(); }
        schedule("strip");
      },
    });
    const openPanel = () => {
      winEl.hidden = false; wins.classList.remove("single"); $("#scene-hint").hidden = true;
      winEl.classList.remove("flash"); void winEl.offsetWidth; winEl.classList.add("flash");
      win.redraw();
    };
    const hidePanel = () => { winEl.hidden = true; wins.classList.add("single"); $("#scene-hint").hidden = false; };
    $(".tl-c", winEl).addEventListener("click", hidePanel);
    $(".tl-m", winEl).addEventListener("click", hidePanel);
    if (LIVE) { const z_ = $(".tl-z", winEl); z_.setAttribute("aria-label", "Open in a new tab"); z_.title = "Open this window in a tab of its own"; }
    $(".tl-z", winEl).addEventListener("click", () => {
      if (LIVE) return openSolo(win);
      winEl.classList.toggle("zoomed"); wins.classList.toggle("wide", win.extra > 0 || winEl.classList.contains("zoomed")); win.redraw();
    });
    // live: the HSO view's green light opens the HSO screen alone in a tab
    const hsoZ = LIVE && $("#win-hso .dots i:nth-child(3)");
    if (hsoZ) {
      hsoZ.classList.add("dot-z"); hsoZ.title = "Open the HSO screen in a tab of its own";
      hsoZ.addEventListener("click", () => { const u = new URL(location.href); u.searchParams.set("solo", "hso"); window.open(u.toString(), "_blank", "noopener"); });
    }
    // the HSO view: Helios's Magnetosphere rung, drawn by hsoview.js
    try {
      if (!S) throw new Error("no scene");
      scene = window.HSOView({
        root: $("#scene-body"), S, stars, orbit: D.ctx.orbit, omni: D.ctx.omni, clock, stamp: (t) => `${clock(t).slice(0, 5)} UTC`, ...viewOpts(),
        ...liveClicks((k) => { openPanel(); win.setCraft(k); }, $("#scene-body"), () => scene, S, keoTime),
        onMMS: (n) => { openPanel(); win.setCraft(n); },
        onOther: (name) => {
          const key = representative(name);
          if (!key) return false;
          openPanel(); win.setCraft(key);
          if (!LIVE && name !== CRAFT[key].name && key !== "sdo") scene.say(`${name}'s data are in Helios; the demo opens ${CRAFT[key].name}, its ${key === "tha" ? "THEMIS" : "Cluster"} example.`);
          return true;
        },
        onRung: (k) => { $("#win-hso .win-title").textContent = `HSO view · ${{ leo: "LEO", mag: "Magnetosphere", moon: "Moon", l1: "L1", sun: "Sun" }[k]}`; },
      });
    } catch (e) {
      $("#scene-body").insertAdjacentHTML("beforeend", '<p class="scene-fail">The HSO view could not load.</p>');
    }
    if (!LIVE) fetch(BASE + "topology.json").then(r => r.json()).then(d => scene && scene.setTopology(d)).catch(() => {});
    // the View menu: field topology and the boundaries
    const viewBtn = $("#view-btn"), viewMenu = $("#view-menu");
    const shutView = () => { viewMenu.hidden = true; viewBtn.setAttribute("aria-expanded", "false"); };
    viewBtn.addEventListener("click", (e) => { e.stopPropagation(); viewMenu.hidden = !viewMenu.hidden; viewBtn.setAttribute("aria-expanded", String(!viewMenu.hidden)); });
    document.addEventListener("click", (e) => { if (!e.target.closest(".viewmenu")) shutView(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") shutView(); });
    $$("#view-menu input[data-view]").forEach(box => box.addEventListener("change", () => {
      if (scene) scene.setView(box.dataset.view, box.checked);
      if (box.dataset.view === "topo") $("#scene-key").hidden = !box.checked;
    }));
    // the time bar: drag to move through the day, or play it at 10, 60 or 600 times real time
    const playBtn = $("#ht-play"), speedBtn = $("#ht-speed"), SPEEDS = [10, 60, 600];
    let speed = 600, playing = null;
    const half = () => (app.b - app.a) / 2;
    const moveTo = (t) => { const h = half(); app.setFocus(t - h, t + h); };
    const stop = () => { playing = null; playBtn.classList.remove("on"); playBtn.setAttribute("aria-label", "Play"); };
    keoTime.move = (t) => { stop(); moveTo(t); };
    slider.addEventListener("input", () => { stop(); moveTo(+slider.value); });
    playBtn.addEventListener("click", () => {
      if (playing) return stop();
      if ((app.a + app.b) / 2 >= ev.span[1] - half() - 1) moveTo(ev.span[0] + half());
      const me = {};
      playing = me; playBtn.classList.add("on"); playBtn.setAttribute("aria-label", "Pause");
      let last = performance.now();
      const step = (now) => {
        if (playing !== me) return;
        if (now <= last) { requestAnimationFrame(step); return; }   // a frame's time from before the click
        const c = (app.a + app.b) / 2 + speed * (now - last) / 1000;
        last = now;
        moveTo(c);
        if (c >= ev.span[1] - half()) return stop();
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    speedBtn.addEventListener("click", () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; speedBtn.textContent = `${speed}×`; });
    $("#ht-event").addEventListener("click", () => { stop(); moveTo(ev.crossing); });
    new ResizeObserver(() => { strip.rebuild(); schedule("panel"); }).observe($(".app-main"));
    await win.ready;
    root.classList.add("ready");
    app.setFocus(app.a, app.b);
    sceneTime(ev.crossing);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
