(function () {
  "use strict";

  var LABEL_TEXT = "· NPC aleatório, simplesmente ignorar";
  var LABEL_CLASS = "focus-random-person-label";
  var REMINDER_ID = "focus-fixed-reminder";
  var PROCESSED_ATTR = "data-focus-random-person-labelled";
  var observer = null;
  var scheduled = false;

  var siteConfigs = [
    {
      name: "YouTube",
      hostMatches: ["youtube.com"],
      commentContainers: [
        // YouTube comment and reply containers.
        "ytd-comment-thread-renderer",
        "ytd-comment-view-model"
      ],
      usernameSelectors: [
        "#author-text",
        "a#author-text",
        "h3 a[href*='/@']"
      ]
    },
    {
      name: "Instagram",
      hostMatches: ["instagram.com"],
      commentContainers: [
        // Instagram comments and nested replies. These avoid the article header.
        "article ul ul li",
        "article ul li ul li",
        "div[role='dialog'] article ul ul li"
      ],
      usernameSelectors: [
        "a[role='link'][href^='/']:not([href*='/p/']):not([href*='/reel/']):not([href*='/explore/'])"
      ]
    },
    {
      name: "Reddit",
      hostMatches: ["reddit.com"],
      commentContainers: [
        // Reddit comments in the current and older logged-out layouts.
        "shreddit-comment",
        "article[data-testid='comment']",
        "div[data-testid='comment']",
        "div[id^='t1_']"
      ],
      usernameSelectors: [
        "a[slot='authorName']",
        "a[data-testid='comment_author_link']",
        "a[href^='/user/']",
        "a[href^='https://www.reddit.com/user/']",
        "a[href^='https://old.reddit.com/user/']"
      ]
    },
    {
      name: "Old Reddit",
      hostMatches: ["old.reddit.com"],
      commentContainers: [
        // Old Reddit comment rows.
        ".commentarea .thing.comment"
      ],
      usernameSelectors: [
        ".tagline a.author"
      ]
    },
    {
      name: "X/Twitter",
      hostMatches: ["x.com", "twitter.com"],
      process: processXReplies
    }
  ];

  function hostMatches(config) {
    return config.hostMatches.some(function (host) {
      return window.location.hostname === host || window.location.hostname.endsWith("." + host);
    });
  }

  function safeQueryAll(root, selector) {
    try {
      return Array.prototype.slice.call(root.querySelectorAll(selector));
    } catch (error) {
      return [];
    }
  }

  function addLabel(usernameElement) {
    if (!usernameElement || usernameElement.nodeType !== 1) {
      return;
    }

    if (usernameElement.getAttribute(PROCESSED_ATTR) === "true") {
      return;
    }

    if (
      usernameElement.nextElementSibling &&
      usernameElement.nextElementSibling.classList.contains(LABEL_CLASS)
    ) {
      usernameElement.setAttribute(PROCESSED_ATTR, "true");
      return;
    }

    var label = document.createElement("span");
    label.className = LABEL_CLASS;
    label.setAttribute("aria-hidden", "true");
    label.textContent = " " + LABEL_TEXT;

    usernameElement.insertAdjacentElement("afterend", label);
    usernameElement.setAttribute(PROCESSED_ATTR, "true");
  }

  function labelFirstUsername(container, usernameSelectors) {
    for (var i = 0; i < usernameSelectors.length; i += 1) {
      var usernames = safeQueryAll(container, usernameSelectors[i]);

      for (var j = 0; j < usernames.length; j += 1) {
        var username = usernames[j];

        if (!username.textContent || !username.textContent.trim()) {
          continue;
        }

        addLabel(username);
        return;
      }
    }
  }

  function processCommentConfig(config) {
    if (typeof config.process === "function") {
      config.process();
      return;
    }

    config.commentContainers.forEach(function (containerSelector) {
      safeQueryAll(document, containerSelector).forEach(function (container) {
        labelFirstUsername(container, config.usernameSelectors);
      });
    });
  }

  function processXReplies() {
    if (window.location.pathname.indexOf("/status/") === -1) {
      return;
    }

    // X/Twitter uses tweet articles for both the main post and replies.
    // On status pages, skip the first tweet article to avoid the post author.
    var tweets = safeQueryAll(document, "main article[data-testid='tweet']");

    tweets.forEach(function (tweet, index) {
      if (index === 0) {
        return;
      }

      labelFirstUsername(tweet, [
        "div[data-testid='User-Name'] a[role='link'][href^='/']:not([href*='/status/'])"
      ]);
    });
  }

  function syncDarkModeClass() {
    var candidates = [document.body, document.documentElement];
    var dark = false;

    for (var i = 0; i < candidates.length; i += 1) {
      var node = candidates[i];
      if (!node) {
        continue;
      }

      var background = window.getComputedStyle(node).backgroundColor;
      var match = background.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!match) {
        continue;
      }

      var red = Number(match[1]);
      var green = Number(match[2]);
      var blue = Number(match[3]);
      var alphaMatch = background.match(/rgba\([^)]*,\s*([0-9.]+)\)/);
      var alpha = alphaMatch ? Number(alphaMatch[1]) : 1;

      if (alpha === 0) {
        continue;
      }

      var luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
      dark = luminance < 0.45;
      break;
    }

    document.documentElement.classList.toggle("focus-daniel-dark", dark);
  }

  function ensureReminder() {
    if (document.getElementById(REMINDER_ID)) {
      return;
    }

    var reminder = document.createElement("div");
    reminder.id = REMINDER_ID;
    reminder.textContent = "Overly focused, it's far from the time to rest now";
    document.documentElement.appendChild(reminder);
  }

  function processPage() {
    syncDarkModeClass();
    ensureReminder();

    siteConfigs.forEach(function (config) {
      if (!hostMatches(config)) {
        return;
      }

      try {
        processCommentConfig(config);
      } catch (error) {
        // Keep the rest of the extension running if a site changes its markup.
      }
    });
  }

  function reconnectObserver() {
    if (!observer || !document.documentElement) {
      return;
    }

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }

  function runScheduledProcess() {
    scheduled = false;

    if (observer) {
      observer.disconnect();
    }

    try {
      processPage();
    } finally {
      reconnectObserver();
    }
  }

  function scheduleProcess() {
    if (scheduled) {
      return;
    }

    scheduled = true;
    window.requestAnimationFrame(runScheduledProcess);
  }

  function startObserver() {
    if (!document.documentElement) {
      return;
    }

    observer = new MutationObserver(scheduleProcess);
    reconnectObserver();
  }

  processPage();
  startObserver();
})();
