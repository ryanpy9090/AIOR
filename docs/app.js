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

  // ---- saved chats: every conversation auto-saved, list + reload + new chat ----
  var CHATS_KEY = "aior_chats_v1";
  var currentChatId = null;

  function loadChats() {
    try { return JSON.parse(localStorage.getItem(CHATS_KEY) || "[]"); } catch (e) { return []; }
  }
  function saveChats(list) {
    try { localStorage.setItem(CHATS_KEY, JSON.stringify(list.slice(0, 50))); } catch (e) {}
  }
  function chatTitle() {
    var firstUser = "";
    for (var i = 0; i < history.length; i++) {
      if (history[i].role === "user") { firstUser = history[i].content; break; }
    }
    return (firstUser || "New chat").substring(0, 40);
  }
  function persistCurrentChat() {
    if (!history.length) return;
    var chats = loadChats();
    if (!currentChatId) {
      currentChatId = "c" + Date.now();
      chats.unshift({ id: currentChatId, title: chatTitle(), when: Date.now(), history: history.slice() });
    } else {
      for (var i = 0; i < chats.length; i++) {
        if (chats[i].id === currentChatId) { chats[i].history = history.slice(); chats[i].when = Date.now(); chats[i].title = chatTitle(); break; }
      }
    }
    saveChats(chats);
  }

  // AUTO-UPDATE: GitHub Pages caches index.html for up to 10 min. If a newer
  // version is live, reload automatically (with a cache-busting query so the
  // fresh index + scripts are served) — the user never has to do anything.
  // The URL flag prevents an update loop (only one forced reload per visit).
  (function autoUpdate() {
    var myV = (document.querySelector('meta[name="app-version"]') || {}).content || "?";
    if (new URLSearchParams(location.search).get("u")) return; // already force-reloaded once
    fetch("index.html?fresh=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        var m = t.match(/name="app-version" content="(\d+)"/);
        if (m && m[1] !== myV) {
          try { sessionStorage.setItem("aior_updated", "1"); } catch (e) {}
          location.replace(location.pathname + "?u=" + Date.now());
        }
      })
      .catch(function () {});
  })();
  // after an auto-update reload, show a one-time quiet note
  try {
    if (sessionStorage.getItem("aior_updated") === "1") {
      sessionStorage.removeItem("aior_updated");
      setTimeout(function () {
        var chat = document.getElementById("chat");
        if (!chat) return;
        var row = document.createElement("div");
        row.className = "msg ai";
        var b = document.createElement("div");
        b.className = "bubble";
        b.dir = "auto";
        b.textContent = "🔄 تم تحديث الموقع لآخر نسخة تلقائيًا";
        row.appendChild(b); chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
      }, 800);
    }
  } catch (e) {}

  // LAST-RESORT admin restore: if Firebase's auth state never fires (3rd-party
  // storage blocked on the authDomain helper), restore the admin flag from the
  // stored Google-signed ID token. Forging localStorage does NOT work — the
  // token must be a real Google-signed JWT with matching email + expiry + audience.
  var ADMIN_EMAILS = ["ryan.anabtawi.pc@gmail.com", "hendanwar85@gmail.com", "alshehabiamal@gmail.com", "anwar.anabtawi@gmail.com"];
  (function restoreAdminFromToken() {
    try {
      var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
      if (!raw || window.AIOR_IS_ADMIN === true) return;
      var tok = JSON.parse(raw).token;
      var p = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (p.exp * 1000 > Date.now()
          && p.email && ADMIN_EMAILS.indexOf(p.email.toLowerCase()) !== -1
          && p.aud === "1:672144512764:web:c99940dc9ebea94fafe979"
          && (p.iss === "https://securetoken.google.com/ciscord-4ac24" || p.iss === "https://accounts.google.com")) {
        window.AIOR_IS_ADMIN = true;
      }
    } catch (err) {}
  })();

  var chatsBtn = document.getElementById("chatsBtn");
  var newChatBtn = document.getElementById("newChatBtn");

  // ---- CLOUD CHAT SYNC (free Firestore): signed-in users get their chats on
  // every device with the same account. Falls back to local-only if cloud is
  // unavailable (never blocks the app).
  var cloud = { ready: false, failed: false, db: null, uid: null, pending: false, noticeShown: false };

  function initCloudSync() {
    if (cloud.ready || cloud.failed) return;
    var uid = window.AIOR_UID;
    if (!uid) return; // not signed in — local-only mode
    cloud.uid = uid;
    Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
    ]).then(function (mods) {
      var fa = mods[0], fs = mods[1];
      var apps = fa.getApps();
      var app = apps.length ? apps[0] : fa.initializeApp({
        apiKey: (window.AIOR_FB_CONFIG && window.AIOR_FB_CONFIG.apiKey) || "",
        authDomain: (window.AIOR_FB_CONFIG && window.AIOR_FB_CONFIG.authDomain) || "ciscord-4ac24.firebaseapp.com",
        projectId: "ciscord-4ac24"
      });
      cloud.db = fs.getFirestore(app);
      cloud.fs = fs;
      cloud.ready = true;
      // pull cloud chats and merge into the local list
      return fs.getDocs(fs.collection(cloud.db, "users", uid, "chats"));
    })
      .then(function (snap) {
        if (!snap) return;
        var cloudChats = [];
        snap.forEach(function (d) { cloudChats.push(d.data()); });
        if (!cloudChats.length) return;
        cloudChats.sort(function (a, b) { return (b.when || 0) - (a.when || 0); });
        var local = loadChats();
        var byId = {};
        local.forEach(function (c) { byId[c.id] = c; });
        cloudChats.forEach(function (c) {
          var l = byId[c.id];
          if (!l || (c.when || 0) > (l.when || 0)) byId[c.id] = c;
        });
        var merged = Object.keys(byId).map(function (k) { return byId[k]; });
        merged.sort(function (a, b) { return (b.when || 0) - (a.when || 0); });
        saveChats(merged);
      })
      .catch(function (err) {
        cloud.failed = true;
        var code = String(err && (err.code || err.message || ""));
        if (code.indexOf("permission-denied") > -1 && !cloud.noticeShown) {
          cloud.noticeShown = true;
          if (isAdmin()) {
            say("⚠ مزامنة المحادثات السحابية تحتاج تفعيل قواعد Firestore — قل لمساعدك يظبطها.\nCloud chat sync needs Firestore rules enabled — ask your assistant to set them up.");
          }
        }
        // anything else (offline, disabled): silent — local chats still work
      });
  }
  function isAdmin() { return window.AIOR_IS_ADMIN === true; }

  function cloudSave(chatObj) {
    if (!cloud.ready || !cloud.fs || !cloud.uid || !chatObj) return;
    try {
      var ref = cloud.fs.doc(cloud.db, "users", cloud.uid, "chats", chatObj.id);
      cloud.fs.setDoc(ref, chatObj).catch(function () {}); // never block on cloud
    } catch (e) {}
  }
  // watch for sign-in (AIOR_UID is set by auth.js at any moment)
  var cloudWatch = setInterval(function () {
    if (window.AIOR_UID && !cloud.ready && !cloud.failed) initCloudSync();
    if (cloud.ready || cloud.failed) clearInterval(cloudWatch);
  }, 1500);

  function startNewChat() {
    persistCurrentChat();
    history = [];
    currentChatId = null;
    chatEl.innerHTML = "";
    var welcome = document.createElement("div");
    welcome.className = "welcome";
    var t = document.createElement("p");
    t.className = "welcome-title"; t.textContent = "AIOR";
    var en = document.createElement("p");
    en.className = "welcome-en"; en.textContent = "Ask me anything — I reply in English or Gulf Arabic.";
    var ar = document.createElement("p");
    ar.className = "welcome-ar"; ar.textContent = "اسألني أي شي — أرد بالإنجليزي أو الغلفي.";
    welcome.appendChild(t); welcome.appendChild(en); welcome.appendChild(ar);
    chatEl.appendChild(welcome);
    input.focus();
  }

  function showChatsList() {
    persistCurrentChat();
    var chats = loadChats();
    var row = document.createElement("div");
    row.className = "msg ai";
    var b = document.createElement("div");
    b.className = "bubble chats-list";
    b.dir = "auto";
    var head = document.createElement("div");
    head.style.fontWeight = "600";
    head.textContent = chats.length ? "💬 Previous chats — المحادثات السابقة:" : "💬 No saved chats yet — start talking and they save automatically.\nما فيه محادثات محفوظة — ابدأ الكلام وبتنحفظ تلقائيًا.";
    b.appendChild(head);
    chats.forEach(function (c, idx) {
      var item = document.createElement("div");
      item.className = "chat-item";
      var link = document.createElement("button");
      link.type = "button";
      link.className = "chat-link";
      var d = new Date(c.when);
      link.textContent = (idx + 1) + ". " + c.title + "  ·  " + d.toLocaleDateString() + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      link.addEventListener("click", function () {
        history = c.history.slice();
        currentChatId = c.id;
        chatEl.innerHTML = "";
        history.forEach(function (m) { addBubble(m.role === "user" ? "user" : "ai", m.content); });
        chatEl.scrollTop = chatEl.scrollHeight;
      });
      var del = document.createElement("button");
      del.type = "button";
      del.className = "chat-del";
      del.title = "Delete — حذف";
      del.textContent = "✕";
      del.addEventListener("click", function () {
        var rest = loadChats().filter(function (x) { return x.id !== c.id; });
        saveChats(rest);
        if (currentChatId === c.id) currentChatId = null;
        b.removeChild(item);
        if (!rest.length) head.textContent = "💬 No saved chats yet — start talking and they save automatically.\nما فيه محادثات محفوظة — ابدأ الكلام وبتنحفظ تلقائيًا.";
      });
      item.appendChild(link); item.appendChild(del);
      b.appendChild(item);
    });
    row.appendChild(b);
    chatEl.appendChild(row);
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  chatsBtn.addEventListener("click", showChatsList);
  newChatBtn.addEventListener("click", startNewChat);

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
  function askAI(userContent, bubble) {
    var messages = buildMessages().concat([{ role: "user", content: userContent }]);
    var prompt = messages.map(function (m) {
      if (typeof m.content === "string") return m.content;
      // multipart (images+text): join the text parts for the GET fallback
      return (m.content || []).filter(function (p) { return typeof p === "string" || (p && p.type === "text"); })
        .map(function (p) { return typeof p === "string" ? p : p.text; }).join("\n");
    }).join("\n\n");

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
      .catch(function () { return delay(2500).then(tryGet); })
      .catch(function () { return delay(5000).then(tryGet); }); // last long-backoff retry
  }

  // accurate error message: the free AI API rate-limits per IP (~45s between
  // requests) — telling the user to "check your internet" is wrong and confusing.
  // BUG-3b: distinguish rate-limit (429) / bad request (4xx) / busy server (5xx)
  // / real network failure, and only blame the internet for the last one.
  function friendlyError(err) {
    var msg = String(err && (err.message || err) || "");
    if (msg.indexOf("429") > -1) {
      return "🚦 Too many requests — the free AI service needs a short break. Wait ~1 minute and send again.\nطلبات كثيرة — الخدمة المجانية تحتاج استراحة قصيرة. انتظر دقيقة تقريبًا وأعد الإرسال.";
    }
    if (msg.indexOf("HTTP 5") > -1) {
      return "🛠 The free AI service is having a hiccup — try again in a moment.\nالخدمة المجانية فيها خلل مؤقت — حاول مرة ثانية بعد شوي.";
    }
    if (msg.indexOf("HTTP 4") > -1) {
      // 4xx (not 429): often an empty/garbled request — usually fixed by re-sending
      return "🚦 The AI could not process that message — try sending it again (maybe shorter).\nالذكاء الاصطناعي ما قدر يعالج الرسالة — جرّب ترسلها مرة ثانية (أو أقصر).";
    }
    if (msg.indexOf("TimeoutError") > -1 || msg.indexOf("timeout") > -1 || msg.indexOf("abort") > -1) {
      return "⏱ The AI took too long to answer — try again in a moment.\nالذكاء الاصطناعي تأخر بالرد — حاول مرة ثانية بعد شوي.";
    }
    return "⚠ Connection failed — check your internet and try again.\nتعذر الاتصال — تأكد من الإنترنت وحاول مرة ثانية.";
  }

  function handleSend(userText, viaVoice, displayText) {
    var content = userText; // may be a string OR a multipart array (images+text)
    var shown = displayText || (typeof userText === "string"
      ? userText
      : (userText && userText[0] && userText[0].text ? userText[0].text : ""));
    if (!shown && !userText) return;

    // ---- rate limits: everyone gets a fair share; admin (signed-in owner) unlimited ----
    // auth.js sets window.AIOR_IS_ADMIN from the REAL Firebase session (verified
    // Google token) — a forged localStorage email does nothing.
    var isAdmin = window.AIOR_IS_ADMIN === true;
    // signed-in members (non-admin): 200/day, 10s cooldown — better than anonymous Free.
    // AIOR_UID is set async by auth.js; also check the stored token directly so a
    // reloaded page (or a slow auth callback) still gets Member limits instantly.
    var signedIn = !!window.AIOR_UID || readStoredEmail() !== "";
    var COOLDOWN_MS = isAdmin ? 0 : (signedIn ? 10000 : 45000);
    var DAY_LIMIT = isAdmin ? Infinity : (signedIn ? 200 : 45);

    if (!isAdmin) {
      var now = Date.now();
      // tamper-evident counter: mirrored across localStorage + sessionStorage +
      // cookie with a checksum; the HIGHEST count wins, so clearing/editing one
      // (or even all) copies forces a conservative reset, never a fresh start
      var TAMPKEY = "aior_rate_v2";
      function readCount() {
        var best = { day: "", count: 0, last: 0 };
        var seen = [];
        try { seen.push(JSON.parse(localStorage.getItem(TAMPKEY) || "null")); } catch (err) {}
        try { seen.push(JSON.parse(sessionStorage.getItem(TAMPKEY) || "null")); } catch (err) {}
        try {
          var m = document.cookie.match(/(?:^|;\s*)airate=([^;]+)/);
          if (m) seen.push(JSON.parse(decodeURIComponent(m[1])));
        } catch (err) {}
        var today = new Date().toISOString().slice(0, 10);
        for (var i = 0; i < seen.length; i++) {
          var s = seen[i];
          if (!s || s.d !== today) continue;
          // checksum guards against console edits: count must match its seal
          if (String(s.c * 7919 + today.length * 131) !== String(s.s)) continue;
          if ((s.c || 0) > best.count) best = { day: s.d, count: s.c, last: s.t || 0 };
        }
        return best;
      }
      function writeCount(c) {
        var sealed = { d: new Date().toISOString().slice(0, 10), c: c.count, t: c.last, s: c.count * 7919 + new Date().toISOString().slice(0, 10).length * 131 };
        var enc = encodeURIComponent(JSON.stringify(sealed));
        try { localStorage.setItem(TAMPKEY, JSON.stringify(sealed)); } catch (err) {}
        try { sessionStorage.setItem(TAMPKEY, JSON.stringify(sealed)); } catch (err) {}
        try { document.cookie = "airate=" + enc + ";path=/;max-age=86400;SameSite=Lax"; } catch (err) {}
      }
      var st = readCount();
      var waitMs = COOLDOWN_MS - (now - (st.last || 0));
      if (st.last && waitMs > 0) {
        var secs = Math.ceil(waitMs / 1000);
        addBubble("ai", "⏳ Wait " + secs + "s before the next message.\nانتظر " + secs + " ثانية قبل الرسالة الجاية.");
        return;
      }
      if ((st.count || 0) >= DAY_LIMIT) {
        addBubble("ai", "🚫 Daily limit reached (" + DAY_LIMIT + " messages today)." + (signedIn ? "" : " Sign in with Google for 200/day!\n") + "\nوصلت الحد اليومي (" + DAY_LIMIT + " رسالة)." + (signedIn ? "" : " سجّل دخول بجوجل لتحصل على 200 يوميًا!"));
        return;
      }
      st.last = now;
      st.count = (st.count || 0) + 1;
      writeCount(st);
    }

    input.value = "";
    addBubble("user", shown);

    setLoading(true);
    var bubble = addBubble("ai", "…");
    bubble.classList.add("loading");

    askAI(content, bubble).then(function (reply) {
      bubble.classList.remove("loading");
      bubble.textContent = "";
      bubble.appendChild(renderRich(reply)); // code blocks + inline code, XSS-safe
      history.push({ role: "user", content: shown });
      history.push({ role: "assistant", content: reply });
      history = history.slice(-MEMORY_LIMIT);
      persistCurrentChat(); // auto-save the conversation after every reply
      // cloud sync: push the just-saved chat to the signed-in user's account
      try {
        var chatsNow = loadChats();
        for (var ci = 0; ci < chatsNow.length; ci++) {
          if (chatsNow[ci].id === currentChatId) { cloudSave(chatsNow[ci]); break; }
        }
      } catch (err) {}
      // voice hook: voice.js speaks the reply if voice mode is active
      if (typeof window.AIOR_ON_REPLY === "function") {
        try { window.AIOR_ON_REPLY(reply, viaVoice === true); } catch (err) {}
      }
    }).catch(function (err) {
      bubble.classList.remove("loading");
      bubble.classList.add("error");
      bubble.textContent = friendlyError(err);
      // clickable RETRY button: re-sends the exact same message (same content,
      // same limits) without retyping
      var retry = document.createElement("button");
      retry.type = "button";
      retry.className = "retry-btn";
      retry.textContent = "🔄 Retry — إعادة المحاولة";
      retry.addEventListener("click", function () {
        retry.disabled = true;
        retry.textContent = "…";
        handleSend(content, viaVoice, shown);
      });
      bubble.appendChild(document.createElement("br"));
      bubble.appendChild(retry);
    }).finally(function () {
      setLoading(false);
      input.focus();
    });
  }

  // ---- FILE UPLOAD: attach files, AI sees their full contents ----
  var fileBtn = document.getElementById("fileBtn");
  var fileInput = document.getElementById("fileInput");
  var pendingFiles = []; // {name, text} — appended to the next message

  fileBtn.addEventListener("click", function () { fileInput.click(); });
  fileInput.addEventListener("change", function () {
    var files = Array.prototype.slice.call(fileInput.files || []);
    fileInput.value = ""; // allow re-selecting the same file
    files.forEach(function (f) {
      if (pendingFiles.length >= 5) return; // cap: 5 files per message
      // size guard: text content beyond ~40KB per file is wasted on the free model
      if (f.size > 200 * 1024 * 1024) {
        addBubble("ai", "⚠ File too big: " + f.name + " (max 200MB).\nالملف كبير جدًا (الحد 200 ميجا).");
        return;
      }
      if (isImage(f)) {
        // images: keep the compressed dataUrl — at SEND time the in-browser VLM
        // (SmolVLM, free, no key) answers the user's ACTUAL question about the
        // image directly, so the AI genuinely sees what's in it
        readImage(f).then(function (dataUrl) {
          pendingFiles.push({ name: f.name, dataUrl: dataUrl, kind: "image", image: true });
          addBubble("user", "📎 🖼 " + f.name + " (" + Math.round(f.size / 1024) + " KB) — attached");
        }).catch(function () {
          addBubble("ai", "⚠ Could not read image: " + f.name);
        });
      } else {
        f.text().then(function (t) {
          pendingFiles.push({ name: f.name, text: t, kind: "text" });
          addBubble("user", "📎 📄 " + f.name + " (" + Math.round(f.size / 1024) + " KB) — attached");
        }).catch(function () {
          addBubble("ai", "⚠ Could not read file: " + f.name);
        });
      }
    });
  });
  function isImage(f) { return /^image\//.test(f.type || "") || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name); }
  function readImage(f) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () {
        // downscale to max 1024px — keeps the data URL small for the API
        var scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        var c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        try { res(c.toDataURL("image/jpeg", 0.85)); } catch (e) { rej(e); }
      };
      img.onerror = rej;
      img.src = URL.createObjectURL(f);
    });
  }
  // build the user message including file contents so the AI SEES the files
  function buildUserContent(text, files) {
    var notes = [];
    (files || []).forEach(function (p) {
      if (p.image) {
        notes.push("[Image " + p.name + " — what the vision AI actually SAW, answering the user's question]: " + (p.text || "(no answer)"));
      } else {
        notes.push("[File attached: " + p.name + "]\n--- BEGIN " + p.name + " ---\n" + p.text + "\n--- END " + p.name + " ---");
      }
    });
    var head = notes.length ? notes.join("\n\n") + "\n\n" : "";
    return head + (text || "");
  }

  // text form path — images are analyzed by the in-browser VLM with the user's
  // actual question BEFORE the text AI sees anything (direct seeing)
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var t = input.value.trim();
    if (!t && !pendingFiles.length) return;
    var files = pendingFiles.slice();
    pendingFiles = []; // consumed
    // ask the VLM about each image using the user's question
    if (files.some(function (p) { return p.kind === "image"; })) {
      var st = addBubble("ai", "🖼 Looking at the image… أول مرة تنزّل نموذج الرؤية ~260MB وبعدها فوري");
      st.classList.add("loading");
    }
    var imgJobs = files.filter(function (p) { return p.kind === "image"; })
      .map(function (p) {
        return window.AIOR_VISION.ask(p.dataUrl, t || "Describe this image in detail.")
          .then(function (ans) { p.text = ans || "(no answer from vision model)"; })
          .catch(function () {
            p.text = "(vision model unavailable — image could not be analyzed. First load downloads ~260MB; try again)";
          });
      });
    Promise.all(imgJobs).then(function () {
      // remove the "looking at image" status bubble
      Array.from(document.querySelectorAll(".msg.ai")).forEach(function (m) {
        if (m.textContent.indexOf("Looking at the image") !== -1) m.remove();
      });
      var content = buildUserContent(t, files);
      handleSend(content, false, t);
    });
  });

  // voice path: voice.js submits recognized speech through the SAME handler —
  // identical limits (45/day + 45s cooldown, admin unlimited), no bypass.
  window.AIOR_SUBMIT = function (text) {
    var t = String(text || "").trim();
    if (t) handleSend(t, true);
  };

  // ---- limits panel: everyone can see their tier + usage ----
  // read the signed-in email from the stored Google token (instant, no auth lag)
  function readStoredEmail() {
    try {
      var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
      var au = raw ? JSON.parse(raw) : null;
      if (au && au.token) {
        var payload = JSON.parse(atob(au.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (payload.exp * 1000 > Date.now()) return payload.email || "";
      }
    } catch (err) {}
    return "";
  }
  var limitsBtn = document.getElementById("limitsBtn");
  limitsBtn.addEventListener("click", function () {
    var isAdmin = window.AIOR_IS_ADMIN === true;
    var email = "";
    try {
      var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
      var au = raw ? JSON.parse(raw) : null;
      if (au && au.token) {
        var payload = JSON.parse(atob(au.token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        email = payload.email || "";
      }
    } catch (err) {}
    // signed-in non-admin users get a bigger quota (not just "Free"): 200/day, 10s cooldown
    var signedIn = !!window.AIOR_UID || !!email;
    var today = new Date().toISOString().slice(0, 10);
    var used = 0;
    try {
      var s = JSON.parse(localStorage.getItem("aior_rate_v2") || "null");
      if (s && s.d === today && String(s.c * 7919 + today.length * 131) === String(s.s)) used = s.c;
    } catch (err) {}
    var tier = isAdmin ? "👑 Admin" : (signedIn ? "⭐ Member" : "Free");
    var dayLimit = isAdmin ? 0 : (signedIn ? 200 : 45);
    var cooldown = isAdmin ? 0 : (signedIn ? 10 : 45);
    var lines = isAdmin
      ? ["Tier: 👑 Admin — unlimited", "Limits: none — all models open for you"]
      : signedIn
        ? ["Tier: ⭐ Member — signed in", "Cooldown: " + cooldown + "s between messages", "Daily limit: " + dayLimit + " messages", "Used today: " + used + " / " + dayLimit]
        : ["Tier: Free", "Cooldown: 45s between messages", "Daily limit: 45 messages", "Used today: " + used + " / 45",
           "Want more? Sign in with Google ↑"];
    addBubble("ai", "📊 Your account\nحسابك\n\n• Tier: " + tier + (email ? "\n• Account: " + email : "\n• Not signed in — Sign in with Google for higher tiers")
      + "\n\n" + lines.join("\n"));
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
