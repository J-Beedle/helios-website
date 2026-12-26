/* Helios Live: the lookups of the coronagraph and SDO pictures (js/corona.js asker). Helioviewer lets no other site read its answers except
 * through a JSONP callback, which runs the script Helioviewer returns. So that script runs here, in a sandboxed frame with
 * no origin of its own, never in the page. The page posts { hvAsk: { token, date, src } }; this checks them, asks
 * getClosestImage, and posts back only the image's id, time and observer distance (the page checks them again). */
(() => {
  const say = (msg) => parent.postMessage(msg, "*");   // ids, times and distances are no secret
  let n = 0;
  window.addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || typeof e.data !== "object" || !e.data.hvAsk || typeof e.data.hvAsk !== "object") return;
    const { token, date, src } = e.data.hvAsk;
    if (!Number.isInteger(token) || token <= 0) return;
    if (typeof date !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(date) || !Number.isInteger(src) || src < 0 || src > 999) {
      say({ hvAnswer: token, failed: true });
      return;
    }
    const name = `hvAnswer${++n}`, s = document.createElement("script");
    let done = false;
    const finish = (msg) => {
      if (done) return;
      done = true; delete window[name]; s.remove();
      say(Object.assign({ hvAnswer: token }, msg));
    };
    // an answer with no image id is "none near this time"; a script that fails to load is a failure
    window[name] = (r) => {
      const id = r && typeof r === "object" ? Number(r.id) : NaN;
      finish(Number.isInteger(id) && id > 0 && typeof r.date === "string" && r.date.length < 40
        ? { closest: { id, date: r.date, dsun: Number(r.dsun) } } : { closest: null });
    };
    s.onerror = () => finish({ failed: true });
    s.onload = () => finish({ failed: true });          // it ran without calling back
    s.src = `https://api.helioviewer.org/v2/getClosestImage/?date=${date}&sourceId=${src}&callback=${name}`;
    document.head.appendChild(s);
  });
  say({ hvReady: true });
})();
