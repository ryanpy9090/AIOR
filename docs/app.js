/* AIOR — cloud AI chat. Free Pollinations.ai API, no key. Vanilla JS only. */
(function () {
  "use strict";

  var API_URL = "https://text.pollinations.ai/";
  var SYSTEM_PROMPT = "You are AIOR, a helpful assistant. Answer in the user's language (Arabic Gulf dialect or English). Be concise.";
  // Model picker = style presets. Pollinations free tier serves ONE model (openai-fast);
  // other model names 404, so presets tune the SYSTEM PROMPT instead. Always works.
  var STYLE_PROMPTS = {
    "openai-fast": "You are AIOR, a helpful assistant. Answer in the user's language (Arabic Gulf dialect or English). Be concise.",
    "qwen-coder": "You are AIOR, an expert programming assistant. Always give complete working code inside ``` fenced blocks with the language label. Explain briefly before/after the code. Answer in the user's language (Arabic Gulf dialect or English).",
    "openai-large": "You are AIOR, a thorough expert. Give complete, detailed, well-structured answers with examples and step-by-step explanations. Use headings and lists when helpful. Answer in the user's language (Arabic Gulf dialect or English).",
    "deepseek-reasoning": "You are AIOR, a careful thinker. Before answering, reason step by step inside a short numbered list, then give the final answer clearly. Answer in the user's language (Arabic Gulf dialect or English)."
  };
  var MEMORY_LIMIT = 10; // last N user/ai messages kept for context

  var chatEl = document.getElementById("chat");
  var form = document.getElementById("composer");
  var input = document.getElementById("input");
  var sendBtn = document.getElementById("sendBtn");
  var clearBtn = document.getElementById("clearBtn");
  var modelSel = document.getElementById("modelSel");

  // restore last chosen model
  try {
    var saved = localStorage.getItem("aior_model");
    if (saved && modelSel.querySelector('option[value="' + saved + '"]')) {
      modelSel.value = saved;
    }
  } catch (e) {}
  modelSel.addEventListener("change", function () {
    try { localStorage.setItem("aior_model", modelSel.value); } catch (e) {}
  });

  function currentModel() { return modelSel.value || "openai-fast"; }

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
    var sys = STYLE_PROMPTS[currentModel()] || SYSTEM_PROMPT;
    var msgs = [{ role: "system", content: sys }];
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

  // Render AI text with ``` fenced code blocks + inline `code`. XSS-safe:
  // every character is HTML-escaped FIRST, then structure is added via DOM.
  function escapeHtml(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function renderRich(text) {
    var frag = document.createDocumentFragment();
    var parts = text.split(/```/); // odd indexes = fenced code
    for (var i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        // prose: inline `code` + line breaks
        var span = document.createElement("span");
        var prose = parts[i];
        var inlineSplit = prose.split(/`([^`\n]+)`/); // odd = inline code
        for (var k = 0; k < inlineSplit.length; k++) {
          if (k % 2 === 1) {
            var code = document.createElement("code");
            code.className = "inline-code";
            code.textContent = inlineSplit[k];
            span.appendChild(code);
          } else if (inlineSplit[k]) {
            span.appendChild(document.createTextNode(inlineSplit[k]));
          }
        }
        frag.appendChild(span);
      } else {
        // fenced block: first line may be a language label
        var raw = parts[i].replace(/^\n+/, "");
        var nl = raw.indexOf("\n");
        var lang = "", body = raw;
        if (nl > -1 && nl <= 20 && /^[a-zA-Z0-9+#-]*$/.test(raw.substring(0, nl).trim())) {
          lang = raw.substring(0, nl).trim();
          body = raw.substring(nl + 1);
        }
        var pre = document.createElement("div");
        pre.className = "codeblock";
        var bar = document.createElement("div");
        bar.className = "codebar";
        var label = document.createElement("span");
        label.textContent = lang || "code";
        var copy = document.createElement("button");
        copy.type = "button";
        copy.className = "copybtn";
        copy.textContent = "Copy";
        copy.addEventListener("click", function () {
          var codeEl = this.parentNode.parentNode.querySelector("code");
          var self = this;
          function done() { self.textContent = "✓ Copied"; setTimeout(function () { self.textContent = "Copy"; }, 1500); }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(codeEl.textContent).then(done, done);
          } else { done(); }
        });
        bar.appendChild(label); bar.appendChild(copy);
        var codeBlock = document.createElement("code");
        codeBlock.className = "block-code";
        codeBlock.textContent = body.replace(/\n+$/, "");
        pre.appendChild(bar); pre.appendChild(codeBlock);
        frag.appendChild(pre);
      }
    }
    return frag;
  }

  // try POST with 2 attempts, then GET with 2 attempts; each attempt 45s timeout
  function askAI(userText, bubble) {
    var messages = buildMessages().concat([{ role: "user", content: userText }]);
    var prompt = messages.map(function (m) { return m.content; }).join("\n\n");

    function tryPost() {
      return fetchWithTimeout(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // always the free model; the picker changes the STYLE (system prompt), not the engine
        body: JSON.stringify({ messages: messages, model: "openai-fast" })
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

    // ---- rate limits: everyone gets a fair share; admin (signed-in owner) unlimited ----
    var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";
    var isAdmin = false;
    try {
      var su = JSON.parse(localStorage.getItem("aior_user") || "null");
      isAdmin = !!(su && su.email && su.email.toLowerCase() === ADMIN_EMAIL);
    } catch (err) {}

    if (!isAdmin) {
      var now = Date.now();
      var COOLDOWN_MS = 30000;          // min 30s between messages
      var DAY_LIMIT = 100;              // max 100 replies per day
      var st = {};
      try { st = JSON.parse(localStorage.getItem("aior_rate") || "{}"); } catch (err) {}
      if (!st.day || st.day !== new Date().toISOString().slice(0, 10)) {
        st = { day: new Date().toISOString().slice(0, 10), count: 0, last: 0 };
      }
      var waitMs = COOLDOWN_MS - (now - (st.last || 0));
      if (waitMs > 0) {
        var secs = Math.ceil(waitMs / 1000);
        addBubble("ai", "⏳ Wait " + secs + "s before the next message.\nانتظر " + secs + " ثانية قبل الرسالة الجاية.");
        return;
      }
      if ((st.count || 0) >= DAY_LIMIT) {
        addBubble("ai", "🚫 Daily limit reached (100 messages). Come back tomorrow!\nوصلت الحد اليومي (100 رسالة). ارجع بكرة!");
        return;
      }
      st.last = now;
      st.count = (st.count || 0) + 1;
      try { localStorage.setItem("aior_rate", JSON.stringify(st)); } catch (err) {}
    }

    input.value = "";
    addBubble("user", userText);

    setLoading(true);
    var bubble = addBubble("ai", "…");
    bubble.classList.add("loading");

    askAI(userText, bubble).then(function (reply) {
      bubble.classList.remove("loading");
      bubble.textContent = "";
      bubble.appendChild(renderRich(reply)); // code blocks + inline code, XSS-safe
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
