/* The wiki's behaviour, on top of site.js. Every page reads without it: folded blocks are
   <details>, menus are <details>, and "All pages" lists everything. */
(function () {
  "use strict";

  var KEY = "ashgrove:spoilers";
  var html = document.documentElement;
  var box = document.getElementById("spoilerSwitch");

  function showing() {
    return html.classList.contains("show-spoilers");
  }

  /* ---------- spoiler switch ---------- */

  function setFolds(open) {
    document.querySelectorAll("details.spoiler, details.spoiler-body").forEach(function (d) {
      d.open = open;
    });
  }

  if (box) {
    box.checked = showing();
    box.addEventListener("change", function () {
      html.classList.toggle("show-spoilers", box.checked);
      try {
        localStorage.setItem(KEY, box.checked ? "show" : "hide");
      } catch (e) {
        /* blocked storage: the switch still works on this page */
      }
      setFolds(box.checked);
      index = null;
    });
  }
  if (showing()) setFolds(true);

  /* A link into a folded block opens it, but only one the reader may see. */
  function openTarget() {
    var id = decodeURIComponent(location.hash.slice(1));
    var target = id && document.getElementById(id);
    for (var el = target; el; el = el.parentElement) {
      if (el.tagName === "DETAILS" && !/spoiler/.test(el.className)) el.open = true;
    }
    if (target) target.scrollIntoView();
  }
  window.addEventListener("hashchange", openTarget);
  if (location.hash) openTarget();

  /* ---------- menus ---------- */

  var menus = document.querySelectorAll("[data-menu]");
  menus.forEach(function (menu) {
    menu.addEventListener("toggle", function () {
      if (menu.open) menus.forEach(function (o) { if (o !== menu) o.open = false; });
    });
    menu.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.open) {
        menu.open = false;
        menu.querySelector("summary").focus();
      }
    });
  });
  document.addEventListener("click", function (e) {
    menus.forEach(function (menu) { if (!menu.contains(e.target)) menu.open = false; });
  });

  /* ---------- search and random page ---------- */

  var index = null;

  function fetchList(file) {
    return fetch(file).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }

  function load() {
    if (!index) {
      var files = showing() ? ["search.json", "search-spoilers.json"] : ["search.json"];
      index = Promise.all(files.map(fetchList)).then(function (lists) {
        return [].concat.apply([], lists);
      });
      index.catch(function () { index = null; });
    }
    return index;
  }

  var random = document.querySelector("[data-random]");
  if (random) {
    random.addEventListener("click", function (e) {
      e.preventDefault();
      load().then(function (list) {
        location.href = list[Math.floor(Math.random() * list.length)][1] + ".html";
      }, function () { location.href = random.href; });
    });
  }

  var input = document.getElementById("wikiSearch");
  var results = document.getElementById("searchResults");
  if (!input || !results) return;
  var active = -1;

  function fold(s) {
    return s.normalize("NFKD").replace(/[\u0300-\u036f']/g, "").toLowerCase();
  }

  function score(name, q) {
    var n = fold(name);
    if (n === q) return 0;
    if (n.indexOf(q) === 0) return 1;
    if (n.indexOf(" " + q) >= 0) return 2;
    return q.split(" ").every(function (w) { return n.indexOf(w) >= 0; }) ? 3 : 9;
  }

  function search(list, q) {
    var found = [];
    list.forEach(function (p) {
      var best = score(p[0], q);
      var name = p[0];
      var anchor = "";
      p[3].forEach(function (a) {
        var s = score(a[0], q);
        if (s < best) { best = s; name = a[0]; anchor = a[1]; }
      });
      if (best === 9 && score(p[2], q) < 2) best = 4;
      if (best < 9) found.push({ score: best, name: name, page: p[0], category: p[2], href: p[1] + ".html" + (anchor ? "#" + anchor : "") });
    });
    return found.sort(function (a, b) { return a.score - b.score || a.name.localeCompare(b.name); }).slice(0, 12);
  }

  function close() {
    results.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function note(text) {
    var li = document.createElement("li");
    li.className = "search__note";
    li.textContent = text;
    results.appendChild(li);
  }

  function update() {
    var q = fold(input.value.trim());
    if (!q) return close();
    load().then(function (list) {
      if (fold(input.value.trim()) !== q) return;
      results.textContent = "";
      active = -1;
      var found = search(list, q);
      found.forEach(function (f, i) {
        var li = document.createElement("li");
        li.id = "result-" + i;
        li.setAttribute("role", "option");
        var a = document.createElement("a");
        a.href = f.href;
        a.tabIndex = -1;
        a.textContent = f.name;
        var small = document.createElement("small");
        small.textContent = f.name === f.page ? f.category : f.page + " · " + f.category;
        a.appendChild(small);
        li.appendChild(a);
        results.appendChild(li);
      });
      if (!found.length) note(input.dataset.none);
      if (!showing()) note(input.dataset.hidden);
      results.hidden = false;
      input.setAttribute("aria-expanded", "true");
    });
  }

  function move(step) {
    var options = results.querySelectorAll("[role=option]");
    if (!options.length) return;
    active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
    options.forEach(function (o, i) { o.setAttribute("aria-selected", String(i === active)); });
    input.setAttribute("aria-activedescendant", options[active].id);
    options[active].scrollIntoView({ block: "nearest" });
  }

  input.addEventListener("focus", function () { load(); update(); });
  input.addEventListener("input", update);
  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter") {
      var pick = results.querySelectorAll("[role=option] a")[Math.max(active, 0)];
      if (pick && !results.hidden) location.href = pick.href;
    } else if (e.key === "Escape") {
      if (results.hidden) input.blur();
      close();
    }
  });
  document.addEventListener("click", function (e) {
    if (!results.contains(e.target) && e.target !== input) close();
  });
  document.addEventListener("keydown", function (e) {
    var tag = document.activeElement && document.activeElement.tagName;
    if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(tag) && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      input.focus();
    }
  });

  /* ---------- sortable tables ---------- */

  document.querySelectorAll("table.sortable").forEach(function (table) {
    var body = table.tBodies[0];
    if (body.rows.length < 3) return;
    table.tHead.querySelectorAll("th").forEach(function (th, column) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = th.textContent;
      th.textContent = "";
      th.appendChild(button);
      button.addEventListener("click", function () {
        var up = th.getAttribute("aria-sort") !== "ascending";
        table.tHead.querySelectorAll("th").forEach(function (o) { o.removeAttribute("aria-sort"); });
        th.setAttribute("aria-sort", up ? "ascending" : "descending");
        Array.prototype.slice.call(body.rows)
          .sort(function (a, b) {
            return (up ? 1 : -1) * a.cells[column].textContent.localeCompare(b.cells[column].textContent, html.lang, { numeric: true });
          })
          .forEach(function (row) { body.appendChild(row); });
      });
    });
  });
})();
