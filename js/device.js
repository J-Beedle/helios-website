/* What this page may cost a phone or an iPad (app.html; the owner, 2026-12-31: more people open Helios Live on them). They have less memory than a computer, a
 * battery and a slower line, and an iPhone closes a page that takes too much of its memory. They get the same data as often; what is spared is what their screen
 * cannot show and what nobody looks at. A computer, also one with a touch screen, gets all it always got.
 *
 *   HsoDevice = {
 *     hand            fingers are its pointer: a phone or an iPad
 *     phone           one of these with a screen under 600 points across
 *     small           the browser says that it has less than 4 GB of memory (Safari says nothing)
 *     saving()        the reader has asked the browser to save data (Safari says nothing)
 *     covered(el, [x0, y0, x1, y1])   nothing of that part of `el` (its own points) can be touched: something lies over it, or it is scrolled away
 *     letGo(canvas)   gives a canvas back, with all that the graphics card holds for it. It must not be used again
 *     after(e, f)     runs f for the press that began with the event e: at once for a mouse; for a finger with the click of its tap, or a moment after it is lifted where no click
 *                     comes. (Safari drops the click of a tap while which a button becomes visible: what closes at a press elsewhere, and uncovers others, has to wait for it)
 *   }
 * Runs before all the others of the page that ask it.
 */
(function (root) {
  "use strict";
  const doc = root.document, nav = root.navigator || {}, matches = (q) => !!root.matchMedia && root.matchMedia(q).matches;
  // (an iPad calls itself a Macintosh, and with a trackpad its pointer is a fine one; no Mac has a touch screen)
  const hand = matches("(pointer: coarse)") || (nav.maxTouchPoints > 1 && /iPad|Macintosh/.test(nav.userAgent || "")), across = root.screen ? Math.min(root.screen.width, root.screen.height) : Infinity;
  function covered(el, [x0, y0, x1, y1]) {
    const b = el.getBoundingClientRect(), N = 5;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const at = doc.elementFromPoint(b.left + x0 + (i + 0.5) / N * (x1 - x0), b.top + y0 + (j + 0.5) / N * (y1 - y0));
      if (at && (at === el || at.contains(el))) return false;
    }
    return true;
  }
  function letGo(cv) {
    if (!cv) return;
    const gl = cv.getContext("webgl2"), x = gl && gl.getExtension("WEBGL_lose_context");
    if (x) x.loseContext();
    cv.width = cv.height = 1; cv.remove();
  }
  function after(e, f) {
    if (e.pointerType === "mouse") { f(); return; }
    let late = 0;
    const go = () => { clearTimeout(late); root.removeEventListener("click", go, true); for (const k of ["pointerup", "pointercancel"]) root.removeEventListener(k, up, true); f(); };
    const up = (u) => { if (u.pointerId === e.pointerId && !late) late = setTimeout(go, 600); };   // (a shorter one would itself be waited for, and looked at, before the click is given)
    root.addEventListener("click", go, true); for (const k of ["pointerup", "pointercancel"]) root.addEventListener(k, up, true);
  }
  root.HsoDevice = { hand, phone: hand && across < 600, small: (nav.deviceMemory || 8) < 4, saving: () => !!(nav.connection && nav.connection.saveData), covered, letGo, after };
  // The dot of the Now button beats three times and rests: its shadow was painted anew sixty times a second for as long as the page was open.
  const dot = hand && doc && doc.querySelector(".la-now i");
  if (dot) dot.style.animationIterationCount = "3";
})(window);
