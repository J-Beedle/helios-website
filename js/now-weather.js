/* The weather of a place as signs (app.html?t=now, the card of a place in js/now-globe.js): one for what the night brings, and a row of them through its hours.
 * The numbers are js/now-clouds.js's, the words js/now-words.js's, and the sky above them is drawn by js/sky-from.js.
 *
 *   svg(sign, day)        a sign as markup: "clear", "partly", "high", "cloudy", "fog", "rain", "snow" or "unknown", a question mark; day: with the Sun in the place of the Moon and the stars
 *   signOf({ kind, falls })  which of them stands for an hour: what falls comes before how much cloud there is
 *   row({ cells, best }, sign)  the row: cells [{ sign, day, label, title }] of one width, and a thin line under the hours that are best for looking up (from, to: in cells)
 *   sky(F, report, said, t)  what is drawn over the stars at one time: { near, high, fog, falls, mm, from: "report" or "forecast" }, or null where nobody has said
 *
 * The signs are drawn in the line manner of the events' signs (js/now-events.js). What lets the stars through is white, cloud is gray, so that the good hours stand out.
 */
(function (root) {
  "use strict";
  const WHITE = "#f2f2fa", GRAY = "#a9abb5";
  // in a box of 24 × 24
  const CLOUD = "M7.2 18.4h9.7a3.7 3.7 0 0 0 .5-7.37 5.4 5.4 0 0 0-10.3-1.1 4.25 4.25 0 0 0 .1 8.47z";
  const cloud = (dy = 0, dx = 0, k = 1) => `<path d="${CLOUD}" transform="translate(${dx} ${dy})${k === 1 ? "" : ` scale(${k})`}" fill="var(--ng-card, #131317)"/><path d="${CLOUD}" transform="translate(${dx} ${dy})${k === 1 ? "" : ` scale(${k})`}" fill="rgba(169,171,181,0.26)" stroke="${GRAY}"/>`;
  const moon = (x, y, r) => `<path d="M${x + r * 0.94} ${y + r * 0.34}A${r} ${r} 0 1 1 ${x - r * 0.34} ${y - r * 0.94}A${r * 0.8} ${r * 0.8} 0 0 0 ${x + r * 0.94} ${y + r * 0.34}z" fill="${WHITE}" stroke="none"/>`;
  const star = (x, y, r) => `<path d="M${x} ${y - r}L${x + r * 0.26} ${y - r * 0.26}L${x + r} ${y}L${x + r * 0.26} ${y + r * 0.26}L${x} ${y + r}L${x - r * 0.26} ${y + r * 0.26}L${x - r} ${y}L${x - r * 0.26} ${y - r * 0.26}z" fill="${WHITE}" stroke="none"/>`;
  function sun(x, y, r, from = 0, to = 8) {
    let rays = "";
    for (let i = from; i < to; i++) { const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), n = (v) => v.toFixed(2); rays += `M${n(x + c * (r + 2.1))} ${n(y + s * (r + 2.1))}L${n(x + c * (r + 4))} ${n(y + s * (r + 4))}`; }
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${WHITE}" stroke="none"/><path d="${rays}" stroke="${WHITE}"/>`;
  }
  const lines = (list) => `<path d="${list.map(([x, y, w]) => `M${x} ${y}h${w}`).join("")}" stroke="${GRAY}" stroke-width="1.6"/>`;
  const SIGNS = {
    clear: (day) => (day ? sun(12, 12, 4.4) : moon(10.6, 13, 7) + star(18, 6.4, 2.9) + star(20.4, 13.6, 1.8)),
    partly: (day) => (day ? sun(15.8, 8.4, 3.6, 4, 9) : moon(16, 8.2, 5.4)) + cloud(3.6, -0.6, 0.86),
    high: (day) => { const w = "M3.2 13.6c2.9-1.8 5.8 1.6 8.8 0s5.9-1.8 8.8 0M5.6 18.2c2.2-1.5 4.3 1.3 6.4 0s4.2-1.5 6.4 0"; return `${day ? sun(12, 9.6, 3.9) : moon(12, 9.8, 6.6)}<path d="${w}" stroke="var(--ng-card, #131317)" stroke-width="3.4"/><path d="${w}" stroke="${GRAY}"/>`; },
    cloudy: () => cloud(-0.6),
    fog: () => lines([[6.5, 6.6, 11], [3.5, 10.4, 15], [5.5, 14.2, 15], [7.5, 18, 9]]),
    rain: () => cloud(-3.6) + `<path d="M8.6 17.6l-1.3 3.6M12.6 17.6l-1.3 3.6M16.6 17.6l-1.3 3.6" stroke="#d3d6e0"/>`,
    snow: () => cloud(-3.6) + [[7.6, 18.2], [12, 20.9], [16.4, 18.2]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.35" fill="${WHITE}" stroke="none"/>`).join(""),
    unknown: () => `<path d="M8.7 9.2a3.4 3.4 0 1 1 5.1 2.95c-1.15.66-1.7 1.35-1.7 2.65" stroke="${GRAY}" stroke-width="1.7"/><circle cx="12.1" cy="18.3" r="1.15" fill="${GRAY}" stroke="none"/>`,
  };
  const svg = (sign, day = false) => (SIGNS[sign] ? `<svg class="ng-wx" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SIGNS[sign](day)}</svg>` : "");
  const signOf = ({ kind, falls }) => falls || kind;

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  function row({ cells, best }) {
    const n = cells.length, at = (v) => `${(100 * v / n).toFixed(1)}%`;
    return `<ul style="--n:${n}">${cells.map(c => `<li title="${esc(c.title)}">${svg(c.sign, c.day)}<span>${esc(c.label)}</span></li>`).join("")}${best ? `<i style="left:${at(best.from)};width:${at(best.to - best.from)}" title="${esc(best.title)}"></i>` : ""}</ul>`;
  }

  /** How much of the sky an airport's words for it stand for, the middle of what each means in eighths: few 1 to 2, scattered 3 to 4, broken 5 to 7. */
  const SHARE = { clear: 0, few: 0.19, sct: 0.44, bkn: 0.75, ovc: 1, hidden: 1 };
  /** said: what the report says on the forecast's scale (js/now-words.js), "" where it says too little. Its cloud then stands before the forecast's; high cloud that its station cannot see is
   *  taken from the forecast. */
  function sky(F, report, said, t) {
    const C = root.NowClouds || require("./now-clouds.js"), q = F ? C.at(F, t) : null, wet = F ? C.falling(F, t) : { falls: null, mm: 0 };
    if (said) return { near: SHARE[report.state], high: report.limit && q && report.state !== "ovc" ? q.high : 0, fog: report.state === "hidden" && !report.falls, falls: report.falls || null, mm: wet.falls === report.falls ? wet.mm : 0, from: "report" };
    // (snow or rain does not come out of the clear sky of the full hour before it: its own hour's cloud stands then, and the least that is called cloudy)
    return q ? { near: wet.falls ? Math.max(q.near, wet.near || 0, 0.75) : q.near, high: q.high, fog: !!q.fog, falls: wet.falls, mm: wet.mm, from: "forecast" } : null;
  }

  const api = { SIGNS, SHARE, svg, signOf, row, sky };
  if (typeof module === "object" && module.exports) module.exports = api;
  root.NowWeather = api;
})(typeof window !== "undefined" ? window : globalThis);
