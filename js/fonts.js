/* The typefaces, beside the page: a style sheet of Google's in the head holds back the first picture for as long as Google takes
 * to answer. Until they are here the words stand in type of the same widths (css/site.css), so nothing moves when they come. */
(function () {
  "use strict";
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = document.currentScript.dataset.href;
  document.head.appendChild(l);
})();
