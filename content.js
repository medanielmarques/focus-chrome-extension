(function () {
  "use strict";

  var ROOT_ID = "focus-sidebar-root";
  var TODOS_KEY = "todos";
  var HIDDEN_SITES_KEY = "hiddenSites";

  var todos = [];
  var hiddenSites = {};
  var root = null;
  var list = null;
  var emptyMessage = null;
  var input = null;
  var siteKey = getSiteKey();

  if (document.getElementById(ROOT_ID)) {
    return;
  }

  function getSiteKey() {
    return window.location.hostname || window.location.protocol || "local";
  }

  function hasStorage() {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  function storageGet(callback) {
    if (!hasStorage()) {
      callback({ todos: [], hiddenSites: {} });
      return;
    }

    chrome.storage.local.get([TODOS_KEY, HIDDEN_SITES_KEY], function (items) {
      callback(items || {});
    });
  }

  function storageSet(values) {
    if (hasStorage()) {
      chrome.storage.local.set(values);
    }
  }

  function normalizeTodos(value) {
    if (!Array.isArray(value)) {
      return [];
    }

    return value
      .filter(function (todo) {
        return todo && typeof todo.text === "string" && todo.text.trim();
      })
      .map(function (todo) {
        return {
          id: String(todo.id || Date.now()),
          text: todo.text.trim(),
          done: Boolean(todo.done)
        };
      });
  }

  function normalizeHiddenSites(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }

    return value;
  }

  function clearElement(element) {
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }
  }

  function createButton(text, className, type) {
    var button = document.createElement("button");
    button.type = type || "button";
    button.className = className;
    button.textContent = text;
    return button;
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
    title.textContent = "FOCO";

    var hideButton = createButton("Ocultar neste site", "focus-sidebar-hide");
    hideButton.addEventListener("click", hideForSite);

    header.appendChild(title);
    header.appendChild(hideButton);

    var form = document.createElement("form");
    form.className = "focus-sidebar-form";
    form.addEventListener("submit", addTodo);

    input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Uma coisa para fazer...";
    input.setAttribute("aria-label", "Nova tarefa");

    var addButton = createButton("Adicionar", "focus-sidebar-add", "submit");

    form.appendChild(input);
    form.appendChild(addButton);

    emptyMessage = document.createElement("p");
    emptyMessage.className = "focus-sidebar-empty";
    emptyMessage.textContent = "Sem tarefas. Escreva uma coisa pequena.";

    list = document.createElement("ul");
    list.className = "focus-sidebar-list";
    list.setAttribute("aria-label", "Tarefas");
    list.addEventListener("change", handleListChange);
    list.addEventListener("click", handleListClick);

    sidebar.appendChild(header);
    sidebar.appendChild(form);
    sidebar.appendChild(emptyMessage);
    sidebar.appendChild(list);

    var tab = createButton("FOCO", "focus-sidebar-tab");
    tab.setAttribute("aria-label", "Abrir sidebar de foco");
    tab.addEventListener("click", showForSite);

    root.appendChild(sidebar);
    root.appendChild(tab);
    document.documentElement.appendChild(root);
  }

  function addTodo(event) {
    event.preventDefault();

    var text = input.value.trim();
    if (!text) {
      return;
    }

    input.value = "";
    saveTodos(
      todos.concat([
        {
          id: String(Date.now()),
          text: text,
          done: false
        }
      ])
    );
  }

  function handleListChange(event) {
    var target = event.target;

    if (!target.matches("input[data-focus-action='toggle']")) {
      return;
    }

    var id = target.getAttribute("data-focus-id");
    saveTodos(
      todos.map(function (todo) {
        if (todo.id !== id) {
          return todo;
        }

        return {
          id: todo.id,
          text: todo.text,
          done: target.checked
        };
      })
    );
  }

  function handleListClick(event) {
    var button = event.target.closest("button[data-focus-action='remove']");

    if (!button) {
      return;
    }

    var id = button.getAttribute("data-focus-id");
    saveTodos(
      todos.filter(function (todo) {
        return todo.id !== id;
      })
    );
  }

  function hideForSite() {
    var nextHiddenSites = Object.assign({}, hiddenSites);
    nextHiddenSites[siteKey] = true;
    saveHiddenSites(nextHiddenSites);
  }

  function showForSite() {
    var nextHiddenSites = Object.assign({}, hiddenSites);
    delete nextHiddenSites[siteKey];
    saveHiddenSites(nextHiddenSites);
  }

  function saveTodos(nextTodos) {
    todos = normalizeTodos(nextTodos);
    render();
    storageSet({ todos: todos });
  }

  function saveHiddenSites(nextHiddenSites) {
    hiddenSites = normalizeHiddenSites(nextHiddenSites);
    render();
    storageSet({ hiddenSites: hiddenSites });
  }

  function renderTodo(todo) {
    var item = document.createElement("li");
    item.className = "focus-sidebar-item";

    if (todo.done) {
      item.classList.add("focus-sidebar-item-done");
    }

    var label = document.createElement("label");
    label.className = "focus-sidebar-check";

    var checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = todo.done;
    checkbox.setAttribute("data-focus-action", "toggle");
    checkbox.setAttribute("data-focus-id", todo.id);

    var text = document.createElement("span");
    text.textContent = todo.text;

    var removeButton = createButton("x", "focus-sidebar-remove");
    removeButton.setAttribute("aria-label", "Remover tarefa");
    removeButton.setAttribute("data-focus-action", "remove");
    removeButton.setAttribute("data-focus-id", todo.id);

    label.appendChild(checkbox);
    label.appendChild(text);
    item.appendChild(label);
    item.appendChild(removeButton);

    return item;
  }

  function render() {
    if (!root || !list || !emptyMessage) {
      return;
    }

    root.classList.toggle("focus-sidebar-hidden", hiddenSites[siteKey] === true);
    clearElement(list);

    todos.forEach(function (todo) {
      list.appendChild(renderTodo(todo));
    });

    emptyMessage.hidden = todos.length > 0;
  }

  function loadStorage() {
    storageGet(function (items) {
      todos = normalizeTodos(items[TODOS_KEY]);
      hiddenSites = normalizeHiddenSites(items[HIDDEN_SITES_KEY]);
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

      if (changes[TODOS_KEY]) {
        todos = normalizeTodos(changes[TODOS_KEY].newValue);
      }

      if (changes[HIDDEN_SITES_KEY]) {
        hiddenSites = normalizeHiddenSites(changes[HIDDEN_SITES_KEY].newValue);
      }

      render();
    });
  }

  ensureSidebar();
  loadStorage();
  watchStorage();
})();
