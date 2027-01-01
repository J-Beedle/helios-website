/* What every page does: the header, the menu, the notes behind the pictures, the background videos, the player
 * and, on the home page, the hero figure.
 */
(function () {
  "use strict";

  // Where each video lives. The overview plays here; the tutorials open on YouTube once their links are added.
  const VIDEOS = {
    overview: { src: "assets/video/overview.mp4" },
    hso: { youtube: "https://www.youtube.com/watch?v=apheUygRnxA" },
    analysis: { youtube: "https://www.youtube.com/watch?v=Qmy5Z28oQF4" },
    workspace: { youtube: "https://www.youtube.com/watch?v=8HvYe8gg7Pc" },
  };
  const LINKS = {
    beta: "https://testflight.apple.com/join/TV8SAtfk",   // TestFlight's public link for the beta
  };

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

  // ── the header hides as you scroll down and comes back as you scroll up ──
  const head = $("#head");
  let lastY = window.scrollY;
  window.addEventListener("scroll", () => {
    const y = window.scrollY;
    head.classList.toggle("solid", y > window.innerHeight * 0.6);
    if (!head.querySelector('[aria-expanded="true"]')) head.classList.toggle("hidden", y > lastY && y > 200);
    lastY = y;
  }, { passive: true });

  // ── the menu ──
  const menuBtn = $("#menu-btn");
  function menu(open) {
    if (open && window.LiveMenu) window.LiveMenu.fold();      // (js/live-menu.js: the list under Helios Live)
    document.body.classList.toggle("menu-open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
    head.classList.remove("hidden");
  }
  menuBtn.addEventListener("click", () => menu(!document.body.classList.contains("menu-open")));
  $("#scrim").addEventListener("click", () => menu(false));
  $("#drawer").addEventListener("click", e => { const a = e.target.closest("a"); if (a && !a.matches("[data-live-menu]")) menu(false); });
  document.addEventListener("keydown", e => { if (e.key !== "Escape") return; const inside = $("#drawer").contains(document.activeElement); menu(false); if (inside) menuBtn.focus(); });

  // ── on the home page, the section you're in is underlined in the header ──
  const homeLinks = $$(".nav a").filter(a => (a.getAttribute("href") || "").startsWith("#"));
  const inMiddle = new Set();                    // no line at all while no section of the menu is in the middle, as at the top
  const spy = new IntersectionObserver(entries => {
    entries.forEach(e => { if (e.isIntersecting) inMiddle.add(e.target.id); else inMiddle.delete(e.target.id); });
    homeLinks.forEach(a => {
      if (inMiddle.has(a.getAttribute("href").slice(1))) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  homeLinks.forEach(a => { const s = $(a.getAttribute("href")); if (s) spy.observe(s); });

  // ── things fade into place as they come into view; those above the screen, and those where a link leads, are there at once ──
  const show = (el, now) => { if (now) el.classList.add("now"); el.classList.add("in"); revealer.unobserve(el); };
  const revealer = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (e.isIntersecting) show(e.target, false);
      else if (e.boundingClientRect.bottom < 0) show(e.target, true);
    });
  }, { rootMargin: "0px 0px -6% 0px" });
  $$(".reveal").forEach(el => revealer.observe(el));
  const showTarget = () => {
    const id = decodeURIComponent(location.hash.slice(1)), el = id && document.getElementById(id);
    if (el) [el, ...$$(".reveal", el)].forEach(x => { if (x.classList.contains("reveal")) show(x, true); });
  };
  window.addEventListener("hashchange", showTarget);
  // what the Tab key reaches is seen at once, with the texts it belongs to
  document.addEventListener("focusin", e => { const r = e.target.closest(".reveal"); if (r && !r.classList.contains("now")) $$(".reveal", r.parentElement).forEach(x => show(x, true)); });
  showTarget();

  // ── the notes behind the pictures ──
  $$("[aria-controls^='note-']").forEach(btn => {
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      $("#" + btn.getAttribute("aria-controls")).classList.toggle("open", open);
    });
  });

  // ── background videos: loaded as they come near, after the page itself, playing only while on screen ──
  const loops = $$(".media video[data-src]");
  // a movie's first picture is asked for as it comes near, too, and never for a set of figures that is not shown
  const posters = new IntersectionObserver(entries => { entries.forEach(e => { if (e.isIntersecting) { posters.unobserve(e.target); e.target.poster = e.target.dataset.poster; } }); }, { rootMargin: "150% 0px" });
  loops.forEach(v => { if (v.dataset.poster) posters.observe(v); });
  const onScreen = new Set();
  const srcOf = (v) => (v.dataset.srcPhone && matchMedia("(max-width: 700px)").matches ? v.dataset.srcPhone : v.dataset.src);   // a phone has a smaller file where there is one
  const run = (v) => { if (v.src && onScreen.has(v) && !still) { const p = v.play(); if (p) p.catch(() => {}); } };
  const loader = new IntersectionObserver(entries => {
    entries.forEach(e => { const v = e.target; if (e.isIntersecting && !v.src) { v.src = srcOf(v); v.load(); run(v); } });
  }, { rootMargin: "100% 0px" });
  const playing = new IntersectionObserver(entries => {
    entries.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) { onScreen.add(v); run(v); } else { onScreen.delete(v); v.pause(); }
    });
  }, { threshold: 0.15 });
  loops.forEach(v => playing.observe(v));
  let begun = false;
  const begin = () => { if (!begun) { begun = true; loops.forEach(v => loader.observe(v)); } };
  window.addEventListener("scroll", begin, { passive: true, once: true });
  if (document.readyState === "complete") setTimeout(begin, 1200); else window.addEventListener("load", () => setTimeout(begin, 1200));

  // ── the overview, in a player over the page ──
  const dialog = $("#player");
  if (dialog) {
    const video = $("video", dialog);
    const stop = () => { video.pause(); if (dialog.open) dialog.close(); };
    $$("[data-play]").forEach(b => b.addEventListener("click", () => {
      const item = VIDEOS[b.dataset.play];
      if (!item || !item.src) return;
      if (!video.src.endsWith(item.src)) video.src = item.src;
      video.controls = true;                                     // not in the page's markup: Safari then paints every link in its own blue first
      dialog.showModal();
      const p = video.play(); if (p) p.catch(() => {});
    }));
    $("#player-close").addEventListener("click", stop);
    dialog.addEventListener("click", e => { if (e.target === dialog) stop(); });
    dialog.addEventListener("close", () => video.pause());
  }

  // ── the tutorials: on YouTube once there's a link, marked as coming until then ──
  $$("[data-video-card]").forEach(a => {
    const yt = (VIDEOS[a.dataset.videoCard] || {}).youtube;
    if (yt) { a.href = yt; a.target = "_blank"; a.rel = "noopener"; return; }
    a.removeAttribute("href");
    a.setAttribute("aria-disabled", "true");
    a.insertAdjacentHTML("beforeend", '<span class="soon">Link coming soon</span>');
  });
  $$("a[data-video]").forEach(a => {
    const yt = (VIDEOS[a.dataset.video] || {}).youtube;
    if (yt) { a.href = yt; a.target = "_blank"; a.rel = "noopener"; }
  });

  // ── the public beta: TestFlight's link once there is one ──
  $$("a[data-link]").forEach(a => {
    const url = LINKS[a.dataset.link];
    if (url) { a.href = url; a.target = "_blank"; a.rel = "noopener"; return; }
    a.removeAttribute("href");
    a.setAttribute("aria-disabled", "true");
    a.insertAdjacentHTML("afterend", '<span class="soon">Link coming soon</span>');
  });

  // ── the fleet's data panels: a row that scrolls, with arrows while it runs out of room ──
  $$("[data-carousel]").forEach(c => {
    const row = $(".cards", c), [prev, next] = $$("[data-dir]", c);
    const sync = () => {
      c.classList.toggle("scrolls", row.scrollWidth > row.clientWidth + 2);
      prev.disabled = row.scrollLeft < 4;
      next.disabled = row.scrollLeft > row.scrollWidth - row.clientWidth - 4;
    };
    [prev, next].forEach(b => b.addEventListener("click", () =>
      row.scrollBy({ left: +b.dataset.dir * row.clientWidth * 0.8, behavior: still ? "auto" : "smooth" })));
    row.addEventListener("scroll", sync, { passive: true });
    new ResizeObserver(sync).observe(row);
    $$("img", row).forEach(i => i.addEventListener("load", sync));
  });

  // ── how it was built: the milestones and the TestFlight builds on a calendar from May to December ──
  const axis = $(".devline .axis");
  if (axis) {
    const BUILDS = ["2026-09-03", "2026-09-04", "2026-09-04", "2026-09-08", "2026-09-08", "2026-09-09", "2026-09-11",
                    "2026-09-13", "2026-09-17", "2026-09-24", "2026-10-12", "2026-10-18", "2026-10-24", "2026-10-26", "2026-11-11", "2026-11-29", "2026-12-10"];
    const MONTHS_N = 8, at = (iso) => {            // a month to each eighth of the axis, as the columns under it
      const [y, m, d] = iso.split("-").map(Number);
      return (m - 5 + (d - 0.5) / new Date(Date.UTC(y, m, 0)).getUTCDate()) / MONTHS_N;
    };
    const mark = (cls, x, nudge = 0) =>
      axis.insertAdjacentHTML("beforeend", `<i class="${cls}" style="left:calc(${(x * 100).toFixed(2)}% + ${nudge}px)"></i>`);
    for (let k = 1; k < MONTHS_N; k++) mark("tick", k / MONTHS_N);
    const seen = {};
    BUILDS.forEach(d => { seen[d] = (seen[d] || 0) + 1; mark("build", at(d), (seen[d] - 1) * 8); });
    $$(".devline [data-date]").forEach(li => mark(li.classList.contains("now") ? "dot now" : "dot", at(li.dataset.date)));
  }

  // ── the hero figure ──
  const canvas = $("#hero");
  if (canvas && window.HeliosHero) {
    if (window.HeliosHero.prepare) window.HeliosHero.prepare(canvas);   // the field model builds while the fonts load
    const fonts = document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]) : Promise.resolve();
    fonts.then(() => window.HeliosHero.start(canvas, "assets/data/hero-geometry.json", "assets/img/earth-equirect.jpg"))
      .catch(err => console.error("Helios hero:", err));
  }
})();
