/* AIOR — cloud AI chat. Free Pollinations.ai API, no key. Vanilla JS only. */
(function () {
  "use strict";

  var API_URL = "https://text.pollinations.ai/";
  var SYSTEM_PROMPT = "You are AIOR, a helpful assistant. Answer in the user's language (Arabic Gulf dialect or English). Be concise.";
  var MEMORY_LIMIT = 10; // last N user/ai messages kept for context

  var chatEl = document.getElementById("chat");
  var form = document.getElementById("composer");
  var input = document.getElementById("input");
  var sendBtn = document.getElementById("sendBtn");
  var clearBtn = document.getElementById("clearBtn");

  // conversation history: [{role, content}] — user + assistant turns only
  var history = [];

  function addBubble(role, text, isError) {
    var welcome = chatEl.querySelector(".welcome");
    if (welcome) welcome.remove();

    var row = document.createElement("div");
    row.className = "msg " + role;

    var bubble = document.createElement("div");
    bubble.className = "bubble" + (isError ? " error" : "");
    bubble.dir = "auto";
    bubble.textContent = text; // XSS-safe: never innerHTML with API text

    row.appendChild(bubble);
    chatEl.appendChild(row);
    chatEl.scrollTop = chatEl.scrollHeight;
    return bubble;
  }

  function setLoading(on) {
    sendBtn.disabled = on;
    input.disabled = on;
  }

  function buildMessages() {
    var msgs = [{ role: "system", content: SYSTEM_PROMPT }];
    // keep only the last MEMORY_LIMIT user/ai messages
    var trimmed = history.slice(-MEMORY_LIMIT);
    return msgs.concat(trimmed);
  }

  function fetchWithTimeout(url, opts, ms) {
    return fetch(url, Object.assign({}, opts, { signal: AbortSignal.timeout(ms) }));
  }

  function fetchOk(res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.text();
  }

  function nonEmpty(text) {
    if (!text || !text.trim()) throw new Error("empty");
    return text.trim();
  }

  function delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // try POST with 2 attempts, then GET with 2 attempts; each attempt 45s timeout
  function askAI(userText, bubble) {
    var messages = buildMessages().concat([{ role: "user", content: userText }]);
    var prompt = messages.map(function (m) { return m.content; }).join("\n\n");

    function tryPost() {
      return fetchWithTimeout(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: messages, model: "openai" })
      }, 45000).then(fetchOk).then(nonEmpty);
    }
    function tryGet() {
      return fetchWithTimeout(API_URL + encodeURIComponent(prompt), {}, 45000)
        .then(fetchOk).then(nonEmpty);
    }

    return tryPost()
      .catch(function () { return delay(1500).then(tryPost); })
      .catch(function () { return delay(2500).then(tryGet); })
      .catch(function () { return delay(2500).then(tryGet); });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var userText = input.value.trim();
    if (!userText) return;

    input.value = "";
    addBubble("user", userText);

    setLoading(true);
    var bubble = addBubble("ai", "…");
    bubble.classList.add("loading");

    askAI(userText, bubble).then(function (reply) {
      bubble.textContent = reply;
      bubble.classList.remove("loading");
      history.push({ role: "user", content: userText });
      history.push({ role: "assistant", content: reply });
      history = history.slice(-MEMORY_LIMIT);
    }).catch(function () {
      bubble.classList.remove("loading");
      bubble.classList.add("error");
      bubble.textContent = "⚠ Connection failed — check your internet and try again.\nتعذر الاتصال — تأكد من الإنترنت وحاول مرة ثانية.";
    }).finally(function () {
      setLoading(false);
      input.focus();
    });
  });

  clearBtn.addEventListener("click", function () {
    history = [];
    chatEl.innerHTML = "";
    var welcome = document.createElement("div");
    welcome.className = "welcome";
    var t = document.createElement("p");
    t.className = "welcome-title";
    t.textContent = "AIOR";
    var en = document.createElement("p");
    en.className = "welcome-en";
    en.textContent = "Ask me anything — I reply in English or Gulf Arabic.";
    var ar = document.createElement("p");
    ar.className = "welcome-ar";
    ar.textContent = "اسألني أي شي — أرد بالإنجليزي أو الغلفي.";
    welcome.appendChild(t); welcome.appendChild(en); welcome.appendChild(ar);
    chatEl.appendChild(welcome);
    input.focus();
  });

  input.focus();
})();
