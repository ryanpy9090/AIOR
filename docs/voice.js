/* AIOR voice — 100% free, no server, no keys, nothing paid.
   STT: two engines with automatic failover:
     1) Web Speech API (Google) — fast when Google speech servers are reachable
     2) Whisper running INSIDE the browser (transformers.js/WASM) — no Google
        servers at all, works from any network. First use downloads ~40 MB from
        the free HuggingFace CDN, then the browser caches it offline.
   TTS: Web Speech API (speechSynthesis).
   Voice messages go through window.AIOR_SUBMIT → the SAME rate limits as text
   (free 45/day + 45s cooldown, admin unlimited). No bypass. */
(function () {
  "use strict";

  var micBtn = document.getElementById("voiceBtn");
  var voiceSel = document.getElementById("voiceSel");
  var contChk = document.getElementById("voiceCont");
  if (!micBtn) return;

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var hasTTS = "speechSynthesis" in window;

  function say(msg) {
    var chat = document.getElementById("chat");
    if (!chat) return;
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

  if (!hasTTS) {
    voiceSel.disabled = true;
    say("🔊 Voice replies not supported in this browser.\nالردود الصوتية غير مدعومة بهذا المتصفح.");
  }

  // ---------- 5 distinct voice presets ----------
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

  function pickVoice(preset, wantArabic) {
    var vs = listVoices();
    if (!vs.length) return null;
    var arabic = vs.filter(function (v) { return /^ar/i.test(v.lang || ""); });
    var en = vs.filter(function (v) { return /^en/i.test(v.lang || ""); });
    // prefer Arabic voices when the reply is Arabic (Xiaomi: often none exist —
    // caller falls back to cloud TTS in that case)
    var pool = (wantArabic && arabic.length) ? arabic : (arabic.length ? arabic.concat(en) : vs);
    if (preset.match) {
      var wanted = preset.match.female ? "female" : "male";
      var hits = pool.filter(function (v) { return voiceGender(v) === wanted; });
      if (hits.length) return hits[0];
    }
    return pool[0];
  }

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
    try { window.speechSynthesis.onvoiceschanged = fillPicker; } catch (e) {}
  }
  voiceSel.addEventListener("change", function () {
    try { localStorage.setItem("aior_voice", voiceSel.value); } catch (e) {}
  });

  // ---------- TTS ----------
  var speaking = false;
  function isArabicText(text) { return /[؟\u0600-\u06FF]/.test(String(text)); }

  function stripForSpeech(text) {
    return String(text)
      .replace(/```[\s\S]*?```/g, " … code block on screen … ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[*_#>]+/g, "")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1")
      .slice(0, 600);
  }

  // FREE cloud-TTS fallback: many Android/Xiaomi/MIUI browsers ship NO working
  // speechSynthesis voices (especially Arabic) — nothing is heard. Uses Google
  // Translate's free TTS endpoint (no key, real Arabic voice, verified working).
  // <audio> playback doesn't need CORS; text is chunked at 200 chars (endpoint
  // limit) and played sequentially.
  var cloudTtsBusy = false;
  var playing = null;
  function cloudSpeak(text) {
    if (cloudTtsBusy) return;
    cloudTtsBusy = true;
    var clean = stripForSpeech(text).replace(/\s+/g, " ").trim();
    if (!clean) { cloudTtsBusy = false; return; }
    // split on word boundaries into <=180-char chunks
    var chunks = [];
    var words = clean.split(" ");
    var cur = "";
    for (var i = 0; i < words.length; i++) {
      if ((cur + " " + words[i]).length > 180 && cur) { chunks.push(cur); cur = words[i]; }
      else cur = cur ? cur + " " + words[i] : words[i];
    }
    if (cur) chunks.push(cur);
    var arabic = isArabicText(clean);
    var lang = arabic ? "ar" : "en";
    var idx = 0;
    var a = new Audio();
    playing = a;
    speaking = true;
    orbState("speaking");
    a.onended = function () {
      idx++;
      if (idx < chunks.length) {
        a.src = "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=" + lang +
                "&q=" + encodeURIComponent(chunks[idx]);
        a.play().catch(ttsDone);
      } else ttsDone();
    };
    a.onerror = ttsDone;
    function ttsDone() {
      speaking = false; cloudTtsBusy = false;
      a.onended = a.onerror = null;
      orbState(voiceActive && wantListening ? "listening" : null);
      if (continuous && voiceActive) startListening(true);
    }
    a.src = "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=" + lang +
            "&q=" + encodeURIComponent(chunks[0]);
    a.play().catch(function () {
      // autoplay policy: needs a user gesture — the mic click counts, but if the
      // reply comes late the play() may reject; retry muted-unmute trick
      a.muted = true;
      a.play().then(function () { a.muted = false; }).catch(ttsDone);
    });
  }

  function speak(text) {
    if (!text) return;
    var arabic = isArabicText(text);
    var preset = PRESETS.filter(function (p) { return p.id === voiceSel.value; })[0] || PRESETS[0];

    // local TTS only when the browser actually has a usable voice for the language
    var usableVoice = null;
    if (hasTTS) {
      var v = pickVoice(preset, arabic);
      if (v && (/^ar/i.test(v.lang || "") || !arabic)) usableVoice = v;
    }

    if (hasTTS && usableVoice) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
      var u = new SpeechSynthesisUtterance(stripForSpeech(text));
      u.voice = usableVoice;
      u.rate = preset.rate; u.pitch = preset.pitch; u.volume = preset.vol;
      u.lang = usableVoice.lang;
      speaking = true;
      orbState("speaking");
      u.onend = u.onerror = function () {
        speaking = false;
        orbState(voiceActive && wantListening ? "listening" : null);
        if (continuous && voiceActive) startListening(true);
      };
      try { window.speechSynthesis.speak(u); } catch (e) { speaking = false; cloudSpeak(text); }
    } else {
      // no usable local voice (Xiaomi Arabic!) → free cloud TTS so he HEARS it
      cloudSpeak(text);
    }
  }

  window.AIOR_ON_REPLY = function (replyText, viaVoice) {
    if (voiceActive && replyText) speak(replyText);
    else if (viaVoice && replyText) speak(replyText);
  };

  // ---------- Gemini-style animated voice orb ----------
  var orb = null;
  function getOrb() {
    if (orb) return orb;
    var chat = document.getElementById("chat");
    if (!chat) return null;
    orb = document.createElement("div");
    orb.className = "voice-orb";
    orb.innerHTML = '<div class="ring"></div><div class="blob"></div>';
    chat.appendChild(orb);
    return orb;
  }
  function orbState(state) {
    var o = getOrb();
    if (!o) return;
    o.classList.remove("listening", "speaking");
    if (state) {
      o.classList.add("show");
      if (state !== "idle") o.classList.add(state);
      o.scrollIntoView({ block: "nearest" });
    } else {
      o.classList.remove("show");
    }
  }

  // ---------- STT state ----------
  var voiceActive = false;
  var continuous = false;
  var wantListening = false;
  // engine: WHISPER ONLY — Google's webkitSpeechRecognition beeps on every
  // restart in continuous mode (user complaint) and fails on blocked networks.
  // Whisper runs in-browser: silent, free, Arabic auto-detect, any device.
  var engine = "whisper";
  var recog = null;

  function setMicState(state) {
    micBtn.classList.remove("recording", "mic-error", "mic-loading");
    if (state === "listening") micBtn.classList.add("recording");
    if (state === "error") micBtn.classList.add("mic-error");
    if (state === "loading") micBtn.classList.add("mic-loading");
  }

  function submitTranscript(text) {
    text = String(text || "").trim();
    if (!text) return false;
    // Whisper/GSR artifacts: "[INAUDIBLE]", "[BLANK_AUDIO]", "[MUSIC]", brackets-only,
    // punctuation-only, filler-mumbles ("uhh ahh ehh") — never submit these as
    // messages (wastes the daily limit)
    var FILLER = /^(?:uh+|um+|ah+|eh+|oh+|hmm+|emm+|err+|اا+|ههه+|آآ+|امم+)\s*$/i;
    var words = text.split(/\s+/);
    var allFiller = words.length > 0 && words.every(function (w) { return FILLER.test(w); });
    if (/^\[.*\]$/.test(text) || /^\binaudible\b$/i.test(text) || allFiller || !/[\p{L}\p{N}\u0600-\u06FF]/u.test(text)) {
      // junk transcript: silently re-arm the mic if still active
      if (wantListening && !speaking && voiceActive) {
        setTimeout(function () { if (wantListening && !speaking) (engine === "sr" ? startListening(true) : startWhisperTurn()); }, 400);
      }
      return false;
    }
    say("🎤 You said: " + text);
    if (typeof window.AIOR_SUBMIT === "function") { window.AIOR_SUBMIT(text); return true; }
    return false;
  }

  // BUG-1 helper: Arabic speech decoded with an English-only pass comes back as
  // Latin-letter gibberish. If a transcript has NO Arabic characters AND no
  // recognizable English words pattern, treat it as a wrong-language decode.
  function looksLikeWrongLanguage(text) {
    var t = String(text || "").trim();
    if (!t) return false;
    var hasArabic = /[\u0600-\u06FF]/.test(t);
    if (hasArabic) return false;
    // long lowercase gibberish with no vowels-pattern is typical of forced-EN decode
    var words = t.split(/\s+/).filter(function (w) { return w.length > 2; });
    return words.length >= 3 && !/[A-Z]/.test(t); // all-lowercase multi-word guess = suspicious
  }

  // ============ ENGINE 1: Google Web Speech (fast path) ============
  // BUG-1b: pick SR language from navigator.language (NOT the text field).
  // If the first attempt returns junk/garbage, retry ONCE with lang=ar-SA.
  var srArabicTried = false; // reset each time the mic is toggled on

  function buildRecognizer(forceLang) {
    var r = new SR();
    if (forceLang) {
      r.lang = forceLang;
    } else {
      var nav = navigator.language || "en-US";
      r.lang = /^ar/i.test(nav) ? "ar-SA" : nav;
    }
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.continuous = false;
    r.onresult = function (ev) {
      var text = "";
      for (var i = 0; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) text += ev.results[i][0].transcript;
      }
      text = String(text || "").trim();
      // BUG-1b: retry ONCE with ar-SA only when the first attempt is EMPTY/GARBAGE
      // (per spec). Real transcripts (any language) are always submitted — never dropped.
      var junk = !text || /^\[.*\]$/.test(text) || !/[\p{L}\p{N}\u0600-\u06FF]/u.test(text);
      if (junk && !forceLang && !/^ar/i.test(r.lang) && !srArabicTried) {
        srArabicTried = true;
        say("🎤 Trying Arabic recognition…\nأجرب التعرف بالعربي…");
        recog = buildRecognizer("ar-SA");
        try { recog.start(); setMicState("listening"); } catch (e) {}
        return;
      }
      submitTranscript(text);
    };
    r.onerror = function (ev) {
      if (ev.error === "not-allowed") {
        say("🎤 Mic blocked — allow microphone access for this site.\nالميكروفون محظور — اسمح بالوصول من إعدادات الموقع.");
        wantListening = false; voiceActive = false; setMicState("error");
      } else if (ev.error === "network") {
        // Google speech servers unreachable from this network — switch ONCE to
        // the in-browser Whisper engine (no Google servers, works anywhere).
        // No retry spam: one clean message, then the free offline engine.
        engine = "whisper";
        say("🎤 Google speech blocked on your network — switching to the FREE offline voice engine (runs inside your browser, no Google servers).\nخدمة جوجل محجوبة من شبكتك — أتحول لمحرك الصوت المجاني اللي يشتغل داخل متصفحك بلا سيرفرات جوجل.");
        if (wantListening) startWhisperTurn();
      } else if (ev.error !== "aborted" && ev.error !== "no-speech" && ev.error !== "service-not-allowed") {
        say("🎤 Voice error: " + ev.error);
      }
      // no-speech / aborted: silently re-armed by onend — no spam
    };
    r.onend = function () {
      if (engine !== "sr") return; // failover in progress
      setMicState(wantListening && !speaking ? "listening" : "off");
      if (wantListening && !speaking) {
        try { r.start(); return; } catch (e) {}
      }
    };
    return r;
  }

  // ============ ENGINE 2: Whisper INSIDE the browser (failover, no servers) ============
  var whisper = { ready: false, loading: false, pipe: null, loadingPromise: null, rec: null, timer: null, chunks: [], speechSeen: false, silenceMs: 0 };

  function loadWhisper() {
    if (whisper.ready) return Promise.resolve();
    if (whisper.loading) return whisper.loadingPromise;
    whisper.loading = true;
    setMicState("loading");
    say("🎤 First time only: downloading the free offline voice engine (~40 MB) — runs inside your browser, cached after this.\nأول مرة فقط: تنزيل محرك الصوت المجاني (~40 ميجا) — يشتغل داخل متصفحك وينحفظ بعدها.");
    whisper.loadingPromise = import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1")
      .then(function (T) {
        // multilingual model + auto language detection → Arabic works too
        return T.pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", { dtype: "q8", device: "wasm" })
          .then(function (p) {
            try { p.model.generation_config.language = null; p.model.generation_config.task = "transcribe"; } catch (err) {}
            return p;
          });
      })
      .then(function (p) {
        whisper.pipe = p; whisper.ready = true; whisper.loading = false;
        say("🎤 ✅ Offline voice engine ready — the mic works from any network now.\nمحرك الصوت جاهز — المايك يشتغل من أي شبكة الحين.");
        return p;
      })
      .catch(function (e) {
        whisper.loading = false;
        setMicState("error");
        say("🎤 Voice engine download failed — check internet once, then click the mic again.\nفشل تنزيل محرك الصوت — تأكد من الإنترنت مرة واضغط المايك ثانية.");
        throw e;
      });
    return whisper.loadingPromise;
  }

  function startWhisperTurn() {
    loadWhisper().then(function () {
      if (!wantListening) return null;
      setMicState("listening");
      micBtn.title = "Listening (offline engine)… stops automatically when you finish";
      return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    }).then(function (stream) {
      if (!stream) return;
      // remember the device language once — Arabic phones get an Arabic STT hint
      try { whisper.devAr = whisper.devAr !== undefined ? whisper.devAr : /^ar/i.test(navigator.language || ""); } catch (e) { whisper.devAr = false; }
      var ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
      var src = ctx.createMediaStreamSource(stream);
      var proc = ctx.createScriptProcessor(4096, 1, 1);
      whisper.chunks = []; whisper.speechSeen = false; whisper.silenceMs = 0;
      proc.onaudioprocess = function (ev) {
        var d = ev.inputBuffer.getChannelData(0);
        whisper.chunks.push(new Float32Array(d));
        var sum = 0;
        for (var i = 0; i < d.length; i++) sum += d[i] * d[i];
        var rms = Math.sqrt(sum / d.length);
        if (rms > 0.008) { whisper.speechSeen = true; whisper.silenceMs = 0; }
        else if (whisper.speechSeen) { whisper.silenceMs += (4096 / 16000) * 1000; }
      };
      src.connect(proc); proc.connect(ctx.destination);
      whisper.rec = { stream: stream, ctx: ctx, proc: proc };
      whisper.timer = setInterval(function () {
        var totalSec = whisper.chunks.length * 4096 / 16000;
        if ((whisper.speechSeen && whisper.silenceMs > 1300) || totalSec > 14) stopWhisperAndTranscribe();
        if (!whisper.speechSeen && totalSec > 8) stopWhisperAndTranscribe();
      }, 300);
    }).catch(function (e) {
      if (e && (e.name === "NotAllowedError" || e.name === "NotFoundError")) {
        say("🎤 Mic blocked — allow microphone access for this site.\nالميكروفون محظور — اسمح بالوصول من إعدادات الموقع.");
        wantListening = false; voiceActive = false; setMicState("error");
      }
    });
  }

  function stopWhisperAndTranscribe() {
    if (!whisper.rec) return;
    clearInterval(whisper.timer); whisper.timer = null;
    var chunks = whisper.chunks;
    try { whisper.rec.proc.disconnect(); } catch (e) {}
    try { whisper.rec.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    try { whisper.rec.ctx.close(); } catch (e) {}
    whisper.rec = null;
    var total = 0;
    chunks.forEach(function (c) { total += c.length; });
    var audio = new Float32Array(total);
    var off = 0;
    chunks.forEach(function (c) { audio.set(c, off); off += c.length; });
    setMicState(voiceActive ? "listening" : "off");
    if (total < 16000) { // < 1s of audio = nothing said
      say("🎤 Didn't hear anything — try again.\nما سمعت شي — جرّب مرة ثانية.");
      if (wantListening && !speaking) setTimeout(startWhisperTurn, 400);
      return;
    }
    whisper.pipe(audio, { chunk_length_s: 30, stride_length_s: 5, language: null, task: "transcribe" }).then(function (out) {
      var text = (out && out.text ? out.text : String(out || "")).trim();
      // BUG-1a: auto-detect may decode Arabic speech as English gibberish.
      // If the first pass is junk or looks like a wrong-language decode, run
      // ONE explicit Arabic pass. The Arabic result is used ONLY when it really
      // contains Arabic text; otherwise the original first-pass transcript is
      // kept — user speech is never dropped.
      var junk = !text || /^\[.*\]$/.test(text) || /^\binaudible\b$/i.test(text) || !/[\p{L}\p{N}\u0600-\u06FF]/u.test(text);
      if (junk || looksLikeWrongLanguage(text)) {
        return whisper.pipe(audio, { chunk_length_s: 30, stride_length_s: 5, language: "arabic", task: "transcribe" })
          .then(function (out2) {
            var text2 = (out2 && out2.text ? out2.text : String(out2 || "")).trim();
            var arabicReal = text2 && /[\u0600-\u06FF]/.test(text2) && !/^\[.*\]$/.test(text2);
            if (arabicReal) return submitTranscript(text2);
            if (text && !junk) return submitTranscript(text); // keep first-pass speech
            if (wantListening && !speaking) setTimeout(startWhisperTurn, 400);
          });
      }
      if (text) submitTranscript(text);
      else if (wantListening && !speaking) setTimeout(startWhisperTurn, 400);
    }).catch(function () {
      say("🎤 Transcription hiccup — try again.\nخلل بالتحويل — جرّب مرة ثانية.");
    });
  }

  // ---------- unified mic control ----------
  function startListening(silent) {
    wantListening = true;
    orbState("listening");
    if (engine === "sr") {
      if (!recog) recog = buildRecognizer();
      try { recog.start(); setMicState("listening"); } catch (e) { /* already started */ }
    } else {
      startWhisperTurn();
    }
    if (!silent) micBtn.title = "Listening… click to stop";
  }

  function stopListening() {
    wantListening = false;
    orbState(null);
    if (engine === "sr") { try { recog && recog.stop(); } catch (e) {} }
    else if (whisper.timer) stopWhisperAndTranscribe();
    setMicState("off");
    micBtn.title = "Voice chat — talk to AIOR";
  }

  micBtn.addEventListener("click", function () {
    voiceActive = !voiceActive;
    if (voiceActive) { srArabicTried = false; startListening(false); }
    else { stopListening(); try { window.speechSynthesis.cancel(); } catch (e) {} try { if (playing) { playing.pause(); playing = null; cloudTtsBusy = false; } } catch (e) {} }
  });

  contChk.addEventListener("change", function () {
    continuous = contChk.checked;
    if (continuous && !voiceActive) micBtn.click(); // continuous starts the mic
    if (!continuous) say("🎤 Continuous mode off — mic closes after each reply.");
  });

  // expose for tests/debug
  window.AIOR_VOICE = {
    presets: PRESETS,
    speak: speak,
    engine: function () { return engine; },
    isSpeaking: function () { return speaking; },
    voicesLoaded: function () { return listVoices().length; },
    isActive: function () { return voiceActive; },
    // test hooks (BUG 1/2 verification)
    _isJunk: function (t) { return !String(t || "").trim() || (/^\[.*\]$/.test(String(t).trim()) || /^\binaudible\b$/i.test(String(t).trim()) || !/[\p{L}\p{N}\u0600-\u06FF]/u.test(String(t).trim())); },
    _wrongLang: looksLikeWrongLanguage,
    _submitTranscript: submitTranscript,
    _loadWhisper: loadWhisper
  };
})();
