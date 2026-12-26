/* The Ashgrove Debt site behaviour. Every feature here is an enhancement: with JS disabled the
   page is still fully readable, the nav opens via a CSS checkbox, and the language
   picker is a plain <details> full of real links. */
(function () {
  "use strict";

  var LANG_KEY = "ashgrove:lang";
  var BANNER_KEY = "ashgrove:langBannerDismissed";
  var html = document.documentElement;
  var pageLang = html.lang;

  function store(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* private mode, blocked storage - nothing here is essential */
    }
  }

  function load(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  /* ---------- mobile nav ---------- */

  var toggle = document.getElementById("navToggle");
  var burger = document.querySelector(".nav__burger");

  if (toggle && burger) {
    var syncBurger = function () {
      burger.setAttribute("aria-expanded", String(toggle.checked));
    };
    toggle.addEventListener("change", syncBurger);
    syncBurger();

    // A <label> is not a button: give it Enter/Space like one.
    burger.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle.checked = !toggle.checked;
        syncBurger();
      }
    });

    // Close the panel after jumping to a section.
    document.querySelectorAll(".nav__links a").forEach(function (a) {
      a.addEventListener("click", function () {
        toggle.checked = false;
        syncBurger();
      });
    });
  }

  /* ---------- language picker ---------- */

  var picker = document.querySelector("[data-lang-picker]");

  if (picker) {
    // Remember an explicit choice, and carry the current section across.
    picker.querySelectorAll("a[hreflang]").forEach(function (a) {
      a.addEventListener("click", function () {
        store(LANG_KEY, a.getAttribute("hreflang"));
        if (location.hash) a.href = a.getAttribute("href") + location.hash;
      });
    });

    document.addEventListener("click", function (e) {
      if (picker.open && !picker.contains(e.target)) picker.open = false;
    });
    picker.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && picker.open) {
        picker.open = false;
        picker.querySelector("summary").focus();
      }
    });
  }

  /* ---------- first-visit language suggestion ---------- */

  // Never redirect automatically: offer, and let the reader decide.
  (function suggestLanguage() {
    var tpl = document.getElementById("langBannerTemplate");
    if (!tpl || !picker || load(LANG_KEY) || load(BANNER_KEY)) return;

    var available = {};
    picker.querySelectorAll("a[hreflang]").forEach(function (a) {
      available[a.getAttribute("hreflang").toLowerCase()] = a;
    });

    var preferred = null;
    var navLangs = navigator.languages || [navigator.language || ""];
    for (var i = 0; i < navLangs.length; i++) {
      var code = String(navLangs[i]).toLowerCase();
      var baseCode = code.split("-")[0];
      var match = available[code] ? code : available[baseCode] ? baseCode :
        Object.keys(available).find(function (candidate) {
          return candidate.split("-")[0] === baseCode;
        });
      if (match) {
        preferred = match;
        break;
      }
    }
    if (!preferred || preferred === pageLang.toLowerCase()) return;

    var target = available[preferred];
    var node = tpl.content.cloneNode(true);
    var banner = node.querySelector(".banner");
    var link = node.querySelector(".banner__switch");

    banner.lang = target.getAttribute("hreflang");
    node.querySelector(".banner__text").textContent = target.dataset.bannerText;
    link.textContent = target.dataset.switchLabel;
    link.href = target.getAttribute("href") + location.hash;
    link.addEventListener("click", function () {
      store(LANG_KEY, target.getAttribute("hreflang"));
    });
    node.querySelector(".banner__dismiss").addEventListener("click", function () {
      store(BANNER_KEY, "1");
      banner.remove();
    });

    document.body.appendChild(node);
  })();

  /* ---------- screenshot gallery and viewer ---------- */

  (function gallery() {
    var root = document.querySelector("[data-gallery]");
    if (!root) return;

    var all = function (selector, from) {
      return Array.prototype.slice.call((from || root).querySelectorAll(selector));
    };
    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    var dialog = document.getElementById("lightbox");
    var tiles = all(".tile");
    var links = tiles.map(function (tile) {
      return tile.querySelector("a");
    });

    root.classList.add("is-enhanced");

    /* ----- filters and the mosaic ----- */

    var chips = all(".chip");
    var more = root.querySelector("[data-show-all]");
    var filter = "highlights";
    var showAll = false;

    // Rows of six columns: a big tile with two small ones, three thirds, mirrored, two halves.
    var GROUPS = [
      ["big", "side", "side"],
      ["third lead", "third", "third"],
      ["sidel", "sidel", "bigr"],
      ["half", "half"]
    ];

    function arrange(shown) {
      var i = 0;
      var g = 0;
      while (i < shown.length) {
        var left = shown.length - i;
        var group;
        if (left === 1) group = ["full"];
        else if (left === 2 || left === 4) group = ["half", "half"];
        else {
          group = GROUPS[g++ % GROUPS.length];
          if (left === 3 && group.length === 2) group = GROUPS[1];
        }
        group.forEach(function (kind) {
          var tile = shown[i++];
          kind.split(" ").forEach(function (k) {
            tile.classList.add("tile--" + k);
          });
        });
      }
    }

    function apply() {
      var shown = [];
      tiles.forEach(function (tile) {
        var on = filter !== "highlights" ? tile.dataset.theme === filter
          : showAll || tile.hasAttribute("data-featured");
        tile.hidden = !on;
        tile.className = "tile";
        if (on) shown.push(tile);
      });
      arrange(shown);
      chips.forEach(function (chip) {
        chip.setAttribute("aria-pressed", String(chip.dataset.filter === filter));
      });
      if (more) {
        more.parentNode.hidden = filter !== "highlights";
        more.textContent = showAll ? more.dataset.showLess : more.dataset.showAll;
        more.setAttribute("aria-expanded", String(showAll));
      }
    }

    chips.forEach(function (chip) {
      chip.addEventListener("click", function () {
        filter = chip.dataset.filter;
        showAll = false;
        apply();
      });
    });
    if (more) {
      more.addEventListener("click", function () {
        showAll = !showAll;
        apply();
        // Collapsing removes most of the page above the button: keep the button in view.
        if (!showAll) more.scrollIntoView({ block: "center" });
      });
    }
    apply();

    /* ----- slideshow ----- */

    var show = root.querySelector("[data-slideshow]");
    var slides = all(".show__slide", show);
    var dots = all(".show__dot", show);
    var pause = show.querySelector(".show__pause");
    var current = 0;
    var stopped = reduced.matches;
    var hovered = false;
    var focused = false;
    var visible = !("IntersectionObserver" in window);
    var timer = null;

    // Restart the clock whenever anything that could stop it changes.
    function schedule() {
      clearTimeout(timer);
      if (stopped || hovered || focused || !visible || document.hidden || (dialog && dialog.open)) return;
      if (slides.length < 2) return;
      timer = setTimeout(function () {
        slide(current + 1);
      }, 6000);
    }

    function slide(i) {
      current = (i + slides.length) % slides.length;
      slides.forEach(function (el, n) {
        el.classList.toggle("is-on", n === current);
      });
      dots.forEach(function (el, n) {
        el.setAttribute("aria-current", String(n === current));
      });
      schedule();
    }

    function syncPause() {
      pause.classList.toggle("is-stopped", stopped);
      pause.setAttribute("aria-label", stopped ? pause.dataset.play : pause.dataset.pause);
      schedule();
    }

    dots.forEach(function (dot, n) {
      dot.addEventListener("click", function () {
        slide(n);
      });
    });
    pause.addEventListener("click", function () {
      stopped = !stopped;
      // Pressing play must not be undone by the pointer and focus still being on the button.
      hovered = focused = false;
      syncPause();
    });
    show.addEventListener("pointerenter", function (e) {
      if (e.pointerType === "mouse") {
        hovered = true;
        schedule();
      }
    });
    show.addEventListener("pointerleave", function () {
      hovered = false;
      schedule();
    });
    show.addEventListener("focusin", function (e) {
      focused = e.target.matches(":focus-visible");
      schedule();
    });
    show.addEventListener("focusout", function () {
      focused = false;
      schedule();
    });
    document.addEventListener("visibilitychange", schedule);
    reduced.addEventListener("change", function () {
      stopped = reduced.matches;
      syncPause();
    });
    if (!visible) {
      new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        schedule();
      }, { threshold: 0.4 }).observe(show);
    }
    if (slides.length < 2) show.querySelector(".show__bar").hidden = true;
    slide(0);
    syncPause();

    /* ----- viewer ----- */

    // Without <dialog> the links simply open the picture.
    if (!dialog || typeof dialog.showModal !== "function") return;

    var img = dialog.querySelector(".lb__img");
    var caption = dialog.querySelector(".lb__caption");
    var counter = dialog.querySelector(".lb__counter");
    var list = [];
    var index = 0;
    var opener = null;

    var thumbOf = function (link) {
      return link.querySelector("img");
    };

    // Keep the art's pixels sharp when enlarging; smooth it when the screen is smaller.
    function sharpen() {
      var scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
      img.style.imageRendering = scale * window.devicePixelRatio >= 1 ? "pixelated" : "auto";
    }

    function preload(i) {
      new Image().src = list[(i + list.length) % list.length].href;
    }

    function view(i) {
      index = (i + list.length) % list.length;
      var link = list[index];
      // The tile's small picture stands in until the large one has arrived.
      var full = new Image();
      img.src = thumbOf(link).currentSrc || thumbOf(link).src;
      full.onload = function () {
        if (dialog.open && list[index] === link) img.src = full.src;
      };
      full.src = link.href;
      img.alt = thumbOf(link).alt;
      caption.textContent = thumbOf(link).alt;
      counter.textContent = counter.dataset.counterTemplate
        .replace("{current}", String(index + 1))
        .replace("{total}", String(list.length));
      preload(index + 1);
      preload(index - 1);
    }

    img.addEventListener("load", sharpen);
    window.addEventListener("resize", function () {
      if (dialog.open && img.naturalWidth) sharpen();
    });

    all("a[data-shot]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        // A tile opens what the grid shows; a slide opens the whole set.
        list = a.closest(".tile")
          ? links.filter(function (link) {
              return !link.parentNode.hidden;
            })
          : links;
        opener = a;
        var at = list.findIndex(function (link) {
          return link.dataset.shot === a.dataset.shot;
        });
        dialog.showModal();
        html.classList.add("is-viewing");
        view(at);
        dialog.querySelector(".lb__close").focus();
        schedule();
      });
    });

    dialog.querySelector(".lb__prev").addEventListener("click", function () {
      view(index - 1);
    });
    dialog.querySelector(".lb__next").addEventListener("click", function () {
      view(index + 1);
    });
    dialog.querySelector(".lb__close").addEventListener("click", function () {
      dialog.close();
    });

    dialog.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        view(index - 1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        view(index + 1);
      }
      // Esc is handled natively by <dialog>.
    });

    // A click beside the picture closes.
    dialog.querySelector(".lb__stage").addEventListener("click", function (e) {
      if (!img.naturalWidth) return;
      var box = img.getBoundingClientRect();
      var scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
      var dx = Math.abs(e.clientX - (box.left + box.width / 2));
      var dy = Math.abs(e.clientY - (box.top + box.height / 2));
      if (dx > (img.naturalWidth * scale) / 2 || dy > (img.naturalHeight * scale) / 2) dialog.close();
    });

    dialog.addEventListener("close", function () {
      html.classList.remove("is-viewing");
      img.removeAttribute("src");
      if (opener) opener.focus();
      schedule();
    });

    // Swipe sideways between pictures. Two fingers are a zoom, not a swipe.
    var start = null;
    dialog.addEventListener(
      "touchstart",
      function (e) {
        start = e.touches.length === 1 ? e.touches[0] : null;
      },
      { passive: true }
    );
    dialog.addEventListener(
      "touchend",
      function (e) {
        if (!start) return;
        var dx = e.changedTouches[0].clientX - start.clientX;
        var dy = e.changedTouches[0].clientY - start.clientY;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) view(index + (dx < 0 ? 1 : -1));
        start = null;
      },
      { passive: true }
    );
  })();

  /* ---------- short videos ---------- */

  (function clips() {
    var root = document.querySelector("[data-clips]");
    if (!root) return;

    var SHOWN = 10;
    var items = Array.prototype.slice.call(root.querySelectorAll(".clip"));
    var links = items.map(function (item) {
      return item.querySelector("a");
    });
    var more = root.querySelector("[data-clips-all]");
    var showAll = false;

    function apply() {
      items.forEach(function (item, i) {
        item.hidden = !showAll && i >= SHOWN;
      });
      more.textContent = showAll ? more.dataset.clipsLess : more.dataset.clipsAll;
      more.setAttribute("aria-expanded", String(showAll));
    }

    root.classList.add("is-enhanced");
    more.parentNode.hidden = items.length <= SHOWN;
    more.addEventListener("click", function () {
      showAll = !showAll;
      apply();
      if (!showAll) more.scrollIntoView({ block: "center" });
    });
    apply();

    // Without <dialog> the links simply open the video.
    var dialog = document.getElementById("player");
    if (!dialog || typeof dialog.showModal !== "function") return;

    var video = dialog.querySelector("video");
    var caption = dialog.querySelector(".lb__caption");
    var counter = dialog.querySelector(".lb__counter");
    var index = 0;
    var opener = null;

    function view(i) {
      index = (i + links.length) % links.length;
      var link = links[index];
      var title = link.querySelector(".clip__title").textContent;
      video.poster = link.querySelector("img").src;
      video.src = link.href;
      video.setAttribute("aria-label", title);
      caption.textContent = title;
      counter.textContent = counter.dataset.counterTemplate
        .replace("{current}", String(index + 1))
        .replace("{total}", String(links.length));
      // A browser may refuse to start with sound: the controls are there.
      var playing = video.play();
      if (playing) playing.catch(function () {});
    }

    links.forEach(function (link, i) {
      link.addEventListener("click", function (e) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        opener = link;
        dialog.showModal();
        html.classList.add("is-viewing");
        view(i);
        dialog.querySelector(".lb__close").focus();
      });
    });

    dialog.querySelector(".lb__prev").addEventListener("click", function () {
      view(index - 1);
    });
    dialog.querySelector(".lb__next").addEventListener("click", function () {
      view(index + 1);
    });
    dialog.querySelector(".lb__close").addEventListener("click", function () {
      dialog.close();
    });
    dialog.addEventListener("keydown", function (e) {
      // On the video itself the arrows seek.
      if (e.target === video || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      view(index + (e.key === "ArrowLeft" ? -1 : 1));
    });
    dialog.querySelector(".lb__stage").addEventListener("click", function (e) {
      if (e.target !== video) dialog.close();
    });
    dialog.addEventListener("close", function () {
      html.classList.remove("is-viewing");
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (opener) opener.focus();
    });
  })();

  /* ---------- lazy YouTube ---------- */

  document.querySelectorAll("[data-video]").forEach(function (facade) {
    facade.addEventListener("click", function () {
      var frame = document.createElement("iframe");
      frame.src =
        "https://www.youtube-nocookie.com/embed/" +
        encodeURIComponent(facade.dataset.video) +
        "?autoplay=1&rel=0";
      frame.title = facade.getAttribute("aria-label") || "";
      frame.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture";
      frame.allowFullscreen = true;
      frame.loading = "lazy";
      facade.replaceWith(frame);
      frame.focus();
    });
  });

  /* ---------- section reveals ---------- */

  (function reveals() {
    var items = document.querySelectorAll(".reveal");
    if (!items.length) return;

    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || !("IntersectionObserver" in window)) {
      items.forEach(function (el) {
        el.classList.add("is-visible");
      });
      return;
    }

    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 }
    );
    items.forEach(function (el) {
      io.observe(el);
    });
  })();
})();
