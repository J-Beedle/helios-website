/* Helios Live: the SDO window's download, step one. Helioviewer lets no other site read its answers except through a
 * JSONP callback, which runs the script Helioviewer returns. So that script runs here, in a sandboxed frame with no
 * origin of its own, never in the page: this asks takeScreenshot for a render (its parameters checked), makes sure that
 * a picture stands behind its id, and posts only the id to the page, and the ms until the file began. The page then opens
 * downloadScreenshot?id=…, served as an attachment. An error or a web page there would take the place of the page. */
(() => {
  const q = new URLSearchParams(location.hash.slice(1));
  const date = q.get("date") || "", scale = +q.get("scale"), src = +q.get("src"), px = +q.get("px");
  const say = (id, took = 0) => parent.postMessage({ hvShot: id, took }, "*");    // an id is no secret
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(date) || !(scale > 0 && scale < 20) || !Number.isInteger(src) || src < 0 || src > 99 ||
      ![512, 1024, 2048, 4096].includes(px)) { say(null); return; }
  /** The file as an image, only until its size is known (about 130 kB of its 1 to 5 MB). */
  function look(id) {
    const im = new Image(), t0 = performance.now();
    const over = (ok) => { clearInterval(timer); im.onload = im.onerror = null; im.src = ""; say(ok ? id : null, Math.round(performance.now() - t0)); };
    const timer = setInterval(() => { if (im.naturalWidth) over(true); }, 50);
    im.onload = () => over(true); im.onerror = () => over(false);
    im.referrerPolicy = "no-referrer";
    im.src = `https://api.helioviewer.org/v2/downloadScreenshot/?id=${id}`;
  }
  window.hvDone = (r) => (r && Number.isInteger(r.id) && r.id > 0 ? look(r.id) : say(null));
  const s = document.createElement("script");
  s.src = `https://api.helioviewer.org/v2/takeScreenshot/?date=${date}&imageScale=${scale}&layers=%5B${src},1,100%5D` +
          `&x0=0&y0=0&width=${px}&height=${px}&display=false&watermark=false&callback=hvDone`;
  s.onerror = () => say(null);
  document.head.appendChild(s);
})();
