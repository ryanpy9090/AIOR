/* AIOR voice — 100% free, no server, no keys.
   STT: Web Speech API (SpeechRecognition) — Chrome/Edge/Safari.
   TTS: Web Speech API (speechSynthesis) — Chrome/Edge/Safari/Firefox.
   Voice messages go through window.AIOR_SUBMIT → the SAME rate limits as text
   (free 45/day + 45s cooldown, admin unlimited). No bypass. */
(function () {
  "use strict";

  var micBtn = document.getElementById("voiceBtn");
  var voiceSel = document.getElementById("voiceSel");
  var contChk = document.getElementById("voiceCont");
  if (!micBtn) return;

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var hasSTT = !!SR;
  var hasTTS = "speechSynthesis" in window;

  function say(msg) {
    // visible status via the chat welcome-free path: reuse a chat bubble helper
    if (typeof window.AIOR_SUBMIT !== "function") return;
    var chat = document.getElementById("chat");
    var row = document.createElement("div");
    row.className = "msg ai";
    var b = document.createElement("div");
    b.className = "bubble voice-status";
    b.dir = "auto";
    b.textContent = msg;
    row.appendChild(b);
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
  }

  // graceful degradation
  if (!hasSTT) {
    micBtn.disabled = true;
    micBtn.title = "Speech recognition not supported in this browser — use Chrome or Edge";
    say("🎤 Voice input needs Chrome or Edge (Firefox does not support speech recognition yet). Text chat still works.\nالإدخال الصوتي يحتاج كروم أو إيدج — المحادثة النصية شغالة.");
  }
  if (!hasTTS) {
    voiceSel.disabled = true;
    say("🔊 Voice replies not supported in this browser.\nالردود الصوتية غير مدعومة بهذا المتصفح.");
  }

  // ---------- 5 distinct voice presets ----------
  // Each preset: pick the best matching installed voice, then tune rate/pitch
  // so every preset SOUNDS different even when only one system voice exists.
  var PRESETS = [
    { id: "normal", label: "🎙 Normal — balanced", match: null,            rate: 1.0,  pitch: 1.0,  vol: 1.0 },
    { id: "deep",   label: "🧔 Deep — low male",   match: { male: true },  rate: 0.9,  pitch: 0.6,  vol: 1.0 },
    { id: "female", label: "👩 Female — bright",   match: { female: true },rate: 1.05, pitch: 1.25, vol: 1.0 },
    { id: "fast",   label: "⚡ Fast — quick",      match: null,            rate: 1.6,  pitch: 1.05, vol: 1.0 },
    { id: "soft",   label: "🌙 Soft — calm whisper",match: null,           rate: 0.85, pitch: 1.1,  vol: 0.55 }
  ];

  function listVoices() {
    try { return window.speechSynthesis.getVoices() || []; } catch (e) { return []; }
  }

  function voiceGender(v) {
    var n = (v.name || "").toLowerCase();
    if (/female|zira|hazel|susan|samantha|victoria|karen|moira|tessa|fiona|serena|allison|ava|aria|jenny|michelle|ana|salma|halima|sana|hoda/.test(n)) return "female";
    if (/male|david|mark|george|james|guy|ryan|eric|brian|daniel|alex|fred|thomas|naayf|majed|hamed|shakir/.test(n)) return "male";
    return null;
  }

  function pickVoice(preset) {
    var vs = listVoices();
    if (!vs.length) return null;
    var arabic = vs.filter(function (v) { return /^ar/i.test(v.lang || ""); });
    var en = vs.filter(function (v) { return /^en/i.test(v.lang || ""); });
    var pool = arabic.length ? arabic.concat(en) : vs;
    if (preset.match) {
      var wanted = preset.match.female ? "female" : "male";
      var hits = pool.filter(function (v) { return voiceGender(v) === wanted; });
      if (hits.length) return hits[0];
    }
    return pool[0];
  }

  // populate picker
  function fillPicker() {
    var saved = null;
    try { saved = localStorage.getItem("aior_voice"); } catch (e) {}
    voiceSel.innerHTML = "";
    PRESETS.forEach(function (p) {
      var o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.label;
      voiceSel.appendChild(o);
    });
    if (saved && PRESETS.some(function (p) { return p.id === saved; })) voiceSel.value = saved;
  }
  fillPicker();
  if (hasTTS) {
    // voices load async in Chrome
    try {
      window.speechSynthesis.onvoiceschanged = fillPicker;
    } catch (e) {}
  }
  voiceSel.addEventListener("change", function () {
    try { localStorage.setItem("aior_voice", voiceSel.value); } catch (e) {}
  });

  // ---------- TTS ----------
  var speaking = false;
  function stripForSpeech(text) {
    // remove code blocks/markdown so the voice reads clean prose
    return String(text)
      .replace(/```[\s\S]*?```/g, " … code block on screen … ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[*_#>]+/g, "")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1")
      .slice(0, 600); // keep replies snappy
  }

  function speak(text) {
    if (!hasTTS || !text) return;
    try { window.speechSynthesis.cancel(); } catch (e) {}
    var preset = PRESETS.filter(function (p) { return p.id === voiceSel.value; })[0] || PRESETS[0];
    var u = new SpeechSynthesisUtterance(stripForSpeech(text));
    var v = pickVoice(preset);
    if (v) u.voice = v;
    u.rate = preset.rate; u.pitch = preset.pitch; u.volume = preset.vol;
    u.lang = v ? v.lang : (/[؟\u0600-\u06FF]/.test(text) ? "ar-SA" : "en-US");
    speaking = true;
    u.onend = u.onerror = function () {
      speaking = false;
      if (continuous) startListening(true); // continuous mode: reopen mic after reply
    };
    try { window.speechSynthesis.speak(u); } catch (e) { speaking = false; }
  }

  // AIOR app.js calls this after every AI reply
  window.AIOR_ON_REPLY = function (replyText, viaVoice) {
    if (voiceActive && replyText) speak(replyText);
    else if (viaVoice && replyText) speak(replyText);
  };

  // ---------- STT ----------
  var voiceActive = false;
  var continuous = false;
  var recog = null;
  var wantListening = false;

  // network errors (Google speech servers unreachable — VPN/region/firewall)
  // retry with backoff, then stop and tell the user what actually works
  var netRetries = 0;
  var NET_BACKOFF_MS = [1000, 3000, 8000];
  function setMicState(state) {
    micBtn.classList.remove("recording", "mic-error");
    if (state === "listening") micBtn.classList.add("recording");
    if (state === "error") micBtn.classList.add("mic-error");
  }

  function buildRecognizer() {
    var r = new SR();
    r.lang = /[؟\u0600-\u06FF]/.test(document.getElementById("input").value) ? "ar-SA" : (navigator.language || "en-US");
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.continuous = false; // one phrase per turn; continuous mode re-arms automatically
    r.onresult = function (ev) {
      netRetries = 0; // success resets the backoff
      var text = "";
      for (var i = 0; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) text += ev.results[i][0].transcript;
      }
      text = text.trim();
      if (text) {
        say("🎤 You said: " + text);
        if (typeof window.AIOR_SUBMIT === "function") window.AIOR_SUBMIT(text);
      }
    };
    r.onerror = function (ev) {
      if (ev.error === "not-allowed") {
        say("🎤 Mic blocked — allow microphone access for this site (puzzle icon → microphone → allow).\nالميكروفون محظور — اسمح بالوصول من إعدادات الموقع.");
        wantListening = false; voiceActive = false; setMicState("error");
      } else if (ev.error === "no-speech") {
        // silent — recognizer restarts via onend, no spam
      } else if (ev.error === "network") {
        if (netRetries < NET_BACKOFF_MS.length) {
          var wait = NET_BACKOFF_MS[netRetries++];
          say("🎤 Speech service hiccup — retrying in " + Math.round(wait / 1000) + "s… (" + netRetries + "/3)\nخلل مؤقت بالخدمة — أعيد المحاولة بعد " + Math.round(wait / 1000) + " ثانية…");
          setTimeout(function () {
            if (wantListening) { try { recog.stop(); } catch (e) {} }
          }, wait);
        } else {
          netRetries = 0;
          wantListening = false; voiceActive = false; setMicState("error");
          say("🎤 ⚠ Google's speech service is unreachable from your network (VPN/region/firewall can cause this).\n\nFixes that work:\n• Turn your VPN off (or on)\n• Try Microsoft Edge — it uses a different speech service\n• Or just type your message\n\nخدمة التعرف على الصوت من جوجل ما توصل من شبكتك.\nالحلول: أطفئ/شغّل VPN • جرّب متصفح Edge • أو اكتب رسالتك.");
        }
      } else if (ev.error !== "aborted" && ev.error !== "service-not-allowed") {
        say("🎤 Voice error: " + ev.error);
      }
    };
    r.onend = function () {
      setMicState(wantListening && !speaking ? "listening" : "off");
      if (wantListening && !speaking) {
        try { r.start(); return; } catch (e) {}
      }
    };
    return r;
  }

  function startListening(silent) {
    if (!hasSTT) return;
    wantListening = true;
    if (!recog) recog = buildRecognizer();
    try { recog.start(); setMicState("listening"); }
    catch (e) { /* already started */ }
    if (!silent) micBtn.title = "Listening… click to stop";
  }

  function stopListening() {
    wantListening = false;
    netRetries = 0;
    try { recog && recog.stop(); } catch (e) {}
    setMicState("off");
    micBtn.title = "Voice chat — talk to AIOR";
  }

  micBtn.addEventListener("click", function () {
    if (!hasSTT) return;
    voiceActive = !voiceActive;
    if (voiceActive) startListening(false);
    else { stopListening(); try { window.speechSynthesis.cancel(); } catch (e) {} }
  });

  contChk.addEventListener("change", function () {
    continuous = contChk.checked;
    if (continuous && !voiceActive) micBtn.click(); // turning on continuous starts the mic
    if (!continuous) say("🎤 Continuous mode off — mic closes after each reply.");
  });

  // expose for tests/debug
  window.AIOR_VOICE = {
    presets: PRESETS,
    speak: speak,
    isSpeaking: function () { return speaking; },
    voicesLoaded: function () { return listVoices().length; },
    isActive: function () { return voiceActive; }
  };
})();
