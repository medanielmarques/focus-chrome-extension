(function () {
  "use strict";

  var ROOT_ID = "focus-sidebar-root";
  var NOTEPAD_KEY = "notepadContent";
  var TODOS_KEY = "todos";
  var SIDEBAR_HIDDEN_KEY = "sidebarHidden";
  var LEGACY_HIDDEN_SITES_KEY = "hiddenSites";
  var BULLET_PREFIX = "\u2022 ";
  var SAVE_DELAY_MS = 300;

  var notepadContent = "";
  var sidebarHidden = false;
  var root = null;
  var editor = null;
  var saveTimer = null;
  var isEditorFocused = false;

  if (document.getElementById(ROOT_ID)) {
    return;
  }

  function hasStorage() {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  function storageGet(callback) {
    if (!hasStorage()) {
      callback({});
      return;
    }

    chrome.storage.local.get(
      [NOTEPAD_KEY, TODOS_KEY, SIDEBAR_HIDDEN_KEY, LEGACY_HIDDEN_SITES_KEY],
      function (items) {
        callback(items || {});
      }
    );
  }

  function storageSet(values) {
    if (hasStorage()) {
      chrome.storage.local.set(values);
    }
  }

  function normalizeSidebarHidden(items) {
    if (typeof items[SIDEBAR_HIDDEN_KEY] === "boolean") {
      return items[SIDEBAR_HIDDEN_KEY];
    }

    var legacy = items[LEGACY_HIDDEN_SITES_KEY];
    if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
      return Object.keys(legacy).length > 0;
    }

    return false;
  }

  function normalizeNotepadContent(value) {
    return typeof value === "string" ? value : "";
  }

  function migrateTodosToNotepad(todos) {
    if (!Array.isArray(todos) || todos.length === 0) {
      return "";
    }

    return todos
      .filter(function (todo) {
        return todo && typeof todo.text === "string" && todo.text.trim();
      })
      .map(function (todo) {
        return BULLET_PREFIX + todo.text.trim();
      })
      .join("\n");
  }

  function createButton(text, className, type) {
    var button = document.createElement("button");
    button.type = type || "button";
    button.className = className;
    button.textContent = text;
    return button;
  }

  function createIconButton(className, ariaLabel, svgMarkup) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.setAttribute("aria-label", ariaLabel);
    button.innerHTML = svgMarkup;
    return button;
  }

  var HIDE_ICON =
    '<svg class="focus-sidebar-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>';

  function toggleSidebar() {
    if (sidebarHidden) {
      showSidebar();
    } else {
      hideSidebar();
    }
  }

  function handleKeydown(event) {
    if (!event.altKey || !event.shiftKey || event.key.toLowerCase() !== "f") {
      return;
    }

    var target = event.target;
    var tagName = target && target.tagName;

    if (
      tagName === "INPUT" ||
      tagName === "TEXTAREA" ||
      tagName === "SELECT" ||
      (target && target.isContentEditable)
    ) {
      return;
    }

    event.preventDefault();
    toggleSidebar();
  }

  function ensureSidebar() {
    root = document.getElementById(ROOT_ID);

    if (root) {
      return;
    }

    root = document.createElement("div");
    root.id = ROOT_ID;

    var sidebar = document.createElement("aside");
    sidebar.className = "focus-sidebar";
    sidebar.setAttribute("aria-label", "Sidebar de foco");

    var header = document.createElement("header");
    header.className = "focus-sidebar-header";

    var title = document.createElement("h2");
    title.textContent = "";

    var hideButton = createIconButton(
      "focus-sidebar-hide",
      "Ocultar sidebar",
      HIDE_ICON
    );
    hideButton.addEventListener("click", hideSidebar);

    header.appendChild(title);
    header.appendChild(hideButton);

    editor = document.createElement("div");
    editor.className = "focus-sidebar-editor";
    editor.setAttribute("contenteditable", "true");
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("aria-label", "Notepad");
    editor.setAttribute("data-placeholder", "Start typing...");
    editor.spellcheck = true;

    editor.addEventListener("keydown", handleEditorKeydown);
    editor.addEventListener("input", handleEditorInput);
    editor.addEventListener("paste", handleEditorPaste);
    editor.addEventListener("focus", handleEditorFocus);
    editor.addEventListener("blur", handleEditorBlur);

    sidebar.appendChild(header);
    sidebar.appendChild(editor);

    var tab = createButton("Dealberry 🍓", "focus-sidebar-tab");
    tab.setAttribute("aria-label", "Abrir sidebar de foco");
    tab.addEventListener("click", showSidebar);

    root.appendChild(sidebar);
    root.appendChild(tab);
    document.documentElement.appendChild(root);
  }

  function getTextAndCursor() {
    var selection = window.getSelection();

    if (!editor || !selection || selection.rangeCount === 0) {
      return {
        text: editor ? editor.innerText : "",
        cursor: editor ? editor.innerText.length : 0
      };
    }

    var range = selection.getRangeAt(0);
    var prefixRange = range.cloneRange();
    prefixRange.selectNodeContents(editor);
    prefixRange.setEnd(range.endContainer, range.endOffset);

    return {
      text: editor.innerText,
      cursor: prefixRange.toString().length
    };
  }

  function setCursor(offset) {
    if (!editor) {
      return;
    }

    editor.focus();

    var selection = window.getSelection();
    if (!selection) {
      return;
    }

    var current = 0;
    var found = false;
    var walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT, null);

    while (walker.nextNode()) {
      var node = walker.currentNode;
      var next = current + node.textContent.length;

      if (offset <= next) {
        var range = document.createRange();
        range.setStart(node, Math.max(0, offset - current));
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        found = true;
        break;
      }

      current = next;
    }

    if (!found) {
      var endRange = document.createRange();
      endRange.selectNodeContents(editor);
      endRange.collapse(false);
      selection.removeAllRanges();
      selection.addRange(endRange);
    }
  }

  function getLineAt(text, offset) {
    var safeOffset = Math.max(0, Math.min(offset, text.length));
    var lineStart = text.lastIndexOf("\n", safeOffset - 1) + 1;
    var nextBreak = text.indexOf("\n", safeOffset);
    var lineEnd = nextBreak === -1 ? text.length : nextBreak;

    return {
      lineStart: lineStart,
      lineEnd: lineEnd,
      line: text.slice(lineStart, lineEnd)
    };
  }

  function isBulletLine(line) {
    return line.indexOf(BULLET_PREFIX) === 0;
  }

  function isEmptyBulletLine(line) {
    return line === BULLET_PREFIX || line === "\u2022";
  }

  function replaceRange(text, start, end, insert) {
    return text.slice(0, start) + insert + text.slice(end);
  }

  function applyEditorText(text, cursor) {
    editor.innerText = text;
    updateEditorEmptyState();
    setCursor(cursor);
  }

  function updateEditorEmptyState() {
    if (!editor) {
      return;
    }

    editor.setAttribute("data-empty", editor.innerText.length ? "false" : "true");
  }

  function handleEditorKeydown(event) {
    var snapshot = getTextAndCursor();
    var text = snapshot.text;
    var cursor = snapshot.cursor;
    var lineInfo = getLineAt(text, cursor);
    var line = lineInfo.line;
    var linePrefix = text.slice(lineInfo.lineStart, cursor);

    if (event.key === " " && linePrefix === "-") {
      event.preventDefault();
      var bulletText = replaceRange(text, lineInfo.lineStart, cursor, BULLET_PREFIX);
      applyEditorText(bulletText, lineInfo.lineStart + BULLET_PREFIX.length);
      scheduleSave();
      return;
    }

    if (event.key === "Enter") {
      if (isBulletLine(line)) {
        event.preventDefault();

        if (isEmptyBulletLine(line)) {
          var withoutBullet = replaceRange(
            text,
            lineInfo.lineStart,
            lineInfo.lineEnd,
            ""
          );
          var insertAt = lineInfo.lineStart;
          var exitText = replaceRange(withoutBullet, insertAt, insertAt, "\n");
          applyEditorText(exitText, insertAt + 1);
        } else {
          var continueText =
            text.slice(0, lineInfo.lineEnd) +
            "\n" +
            BULLET_PREFIX +
            text.slice(lineInfo.lineEnd);
          var continueCursor = lineInfo.lineEnd + 1 + BULLET_PREFIX.length;
          applyEditorText(continueText, continueCursor);
        }

        scheduleSave();
      }

      return;
    }

    if (event.key === "Backspace" && isBulletLine(line) && isEmptyBulletLine(line)) {
      if (cursor <= lineInfo.lineStart + BULLET_PREFIX.length) {
        event.preventDefault();
        var plainText = replaceRange(text, lineInfo.lineStart, lineInfo.lineEnd, "");
        applyEditorText(plainText, lineInfo.lineStart);
        scheduleSave();
      }
    }
  }

  function handleEditorInput() {
    updateEditorEmptyState();
    scheduleSave();
  }

  function handleEditorPaste(event) {
    event.preventDefault();

    var pasted = event.clipboardData && event.clipboardData.getData("text/plain");
    if (typeof pasted !== "string" || !pasted) {
      return;
    }

    var snapshot = getTextAndCursor();
    var nextText = replaceRange(snapshot.text, snapshot.cursor, snapshot.cursor, pasted);
    applyEditorText(nextText, snapshot.cursor + pasted.length);
    scheduleSave();
  }

  function handleEditorFocus() {
    isEditorFocused = true;
  }

  function handleEditorBlur() {
    isEditorFocused = false;
    flushSave();
    syncEditorFromStorage(false);
  }

  function hideSidebar() {
    saveSidebarHidden(true);
  }

  function showSidebar() {
    saveSidebarHidden(false);
  }

  function scheduleSave() {
    notepadContent = editor ? editor.innerText : notepadContent;

    if (saveTimer) {
      clearTimeout(saveTimer);
    }

    saveTimer = setTimeout(function () {
      saveTimer = null;
      flushSave();
    }, SAVE_DELAY_MS);
  }

  function flushSave() {
    if (!editor) {
      return;
    }

    notepadContent = editor.innerText;
    storageSet({ notepadContent: notepadContent });
  }

  function saveSidebarHidden(nextSidebarHidden) {
    sidebarHidden = Boolean(nextSidebarHidden);
    render();
    storageSet({ sidebarHidden: sidebarHidden });
  }

  function syncEditorFromStorage(force) {
    if (!editor) {
      return;
    }

    if (!force && isEditorFocused) {
      return;
    }

    if (editor.innerText !== notepadContent) {
      editor.innerText = notepadContent;
      updateEditorEmptyState();
    }
  }

  function render() {
    if (!root) {
      return;
    }

    root.classList.toggle("focus-sidebar-hidden", sidebarHidden);
    updateEditorEmptyState();
  }

  function loadStorage() {
    storageGet(function (items) {
      var content = normalizeNotepadContent(items[NOTEPAD_KEY]);

      if (!content) {
        content = migrateTodosToNotepad(items[TODOS_KEY]);
      }

      notepadContent = content;
      sidebarHidden = normalizeSidebarHidden(items);
      syncEditorFromStorage(true);
      render();
    });
  }

  function watchStorage() {
    if (!hasStorage() || !chrome.storage.onChanged) {
      return;
    }

    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== "local") {
        return;
      }

      if (changes[NOTEPAD_KEY]) {
        notepadContent = normalizeNotepadContent(changes[NOTEPAD_KEY].newValue);
        syncEditorFromStorage(false);
      }

      if (changes[SIDEBAR_HIDDEN_KEY]) {
        sidebarHidden = Boolean(changes[SIDEBAR_HIDDEN_KEY].newValue);
        render();
      }
    });
  }

  ensureSidebar();
  loadStorage();
  watchStorage();
  document.addEventListener("keydown", handleKeydown);
})();
