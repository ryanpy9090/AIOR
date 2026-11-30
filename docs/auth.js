// AIOR — Sign in with Google (Firebase Auth, project ciscord-4ac24).
// Two free flows with automatic fallback:
//   1) signInWithRedirect (primary — works on mobile, never popup-blocked)
//   2) signInWithPopup (auto-fallback when the redirect RETURN path fails —
//      Chrome's 3rd-party-cookie blocking breaks the redirect storage handshake
//      on the authDomain helper; popup completes in 1st-party context directly)
// Session persists (Firebase local persistence) + a mirrored token in
// localStorage/sessionStorage for instant button restore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

var app = initializeApp(firebaseConfig);
var auth = getAuth(app);
auth.setPersistence(browserLocalPersistence);
var provider = new GoogleAuthProvider();

var authBtn = document.getElementById("authBtn");
// admins: full list — unlimited messages, no cooldown
var ADMIN_EMAILS = [
  "ryan.anabtawi.pc@gmail.com",
  "hendanwar85@gmail.com",
  "alshehabi.amal@gmail.com",
  "anwar.anabtawi@gmail.com"
];
function isAdminEmail(email) {
  if (!email) return false;
  var e = email.toLowerCase();
  return ADMIN_EMAILS.indexOf(e) !== -1;
}
// publish the signed-in user's UID for cloud chat sync (app.js reads it)
function publishUid(user) {
  window.AIOR_UID = user && user.uid ? user.uid : null;
  window.AIOR_EMAIL = user && user.email ? user.email : null;
}

// ---------- state flags ----------
var signOutRequested = false;    // true ONLY after the user clicks sign-out
var redirectFailedOnce = false;  // redirect return path failed → next click uses popup

// publish admin flag for app.js — refreshed with the token so it never goes stale
function publishIdentity(user) {
  if (!user) {
    publishUid(null);
    // only clear the admin flag when there is NO valid stored token — a valid
    // Google-signed token in storage means the session exists even when Firebase
    // can't see it (3rd-party storage blocked); wiping the flag there would
    // downgrade a signed-in admin silently
    var stN = readStoredAuth();
    if (!(stN && stN.valid)) {
      window.AIOR_IS_ADMIN = false;
    }
    // RACE FIX (return-path bug): onAuthStateChanged can fire null AFTER a
    // successful redirect sign-in when 3rd-party storage is blocked (Firebase
    // could not restore the session yet). Wiping the fresh token here would
    // erase the just-completed sign-in and revert the button on next load.
    // So: wipe ONLY when the user actually signed out (or token expired).
    if (signOutRequested) {
      try { sessionStorage.removeItem("aior_auth"); } catch (e) {}
      try { localStorage.removeItem("aior_auth"); } catch (e) {}
      signOutRequested = false;
      return;
    }
    var st0 = readStoredAuth();
    if (!st0 || !st0.valid) {
      try { sessionStorage.removeItem("aior_auth"); } catch (e) {}
      try { localStorage.removeItem("aior_auth"); } catch (e) {}
    }
    return;
  }
  var isAdmin = isAdminEmail(user.email || (user.providerData && user.providerData[0] && user.providerData[0].email));
  window.AIOR_IS_ADMIN = isAdmin;
  publishUid(user);
  user.getIdToken().then(function (tok) {
    window.AIOR_IS_ADMIN = isAdmin; // re-confirm after refresh
    // store in BOTH stores: sessionStorage for the instant restore, localStorage
    // so the button + admin tier survive browser restarts (local persistence)
    var payload = JSON.stringify({ token: tok, t: Date.now() });
    try { sessionStorage.setItem("aior_auth", payload); } catch (e) {}
    try { localStorage.setItem("aior_auth", payload); } catch (e) {}
  }).catch(function () {});
}
// keep it fresh — the ID token expires after 1h, so refresh the flag every 10 min
setInterval(function () { publishIdentity(auth.currentUser); }, 10 * 60 * 1000);

// read + validate the mirrored token (unexpired? has email?) — also returns the
// wrapper timestamp so the 1s poll can detect a JUST-written token
function readStoredAuth() {
  try {
    var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
    if (!raw) return null;
    var wrap = JSON.parse(raw);
    var tok = wrap.token;
    var p = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    var valid = p.exp * 1000 > Date.now() && !!p.email;
    return { payload: p, token: tok, valid: valid, writtenAt: wrap.t || 0 };
  } catch (e) { return null; }
}

function setBtnSignedIn(user) {
  var email = user.email || (user.providerData && user.providerData[0] && user.providerData[0].email) || "";
  var isAdmin = isAdminEmail(email);
  var tier = isAdmin ? "👑 Admin" : "Signed in";
  // displayName can be null on some Google accounts — never crash here or the
  // button stays stuck on "Sign in with Google" after a successful sign-in
  var name = (user.displayName || (email ? email.split("@")[0] : "User")).split(" ")[0];
  authBtn.textContent = "👤 " + name + " · " + tier + " · Sign out";
  authBtn.title = "Signed in as " + email + " (tier: " + tier + ") — session stays on THIS device only";
  authBtn.classList.add("signed-in");
  if (isAdmin) authBtn.classList.add("admin");
}

function setBtnSignedOut() {
  // don't wipe a restored signed-in state: if a stored Google token exists
  // (3rd-party storage blocked the Firebase handshake), keep showing signed-in —
  // unless the user explicitly signed out just now
  var st = readStoredAuth();
  if (st && st.valid && !signOutRequested) {
    setBtnSignedIn({ email: st.payload.email, displayName: st.payload.name || null });
    return;
  }
  authBtn.textContent = "Sign in with Google";
  authBtn.title = "Sign in with your Google account";
  authBtn.classList.remove("signed-in", "admin");
}

function showAuthError(code, hint) {
  authBtn.title = "Sign-in failed: " + (code || "unknown") + (hint ? " — " + hint : "");
  var chat = document.getElementById("chat");
  if (chat) {
    var row = document.createElement("div");
    row.className = "msg ai";
    var b = document.createElement("div");
    b.className = "bubble";
    b.dir = "auto";
    b.textContent = "⚠ Google sign-in failed: " + (code || "unknown") + (hint ? "\n" + hint : "\nفشل تسجيل الدخول — حاول مرة ثانية أو استخدم متصفح ثاني.");
    row.appendChild(b); chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
  }
}

// ---------- FLOW 2: popup (fallback) ----------
var pollTimer = null;
// poll every 1s (user-requested): the popup's postMessage handshake can be broken
// by storage blocking even though the sign-in itself succeeded — polling catches
// the session the moment Firebase writes it, and a final reload re-reads persistence
function startAuthPoll() {
  if (pollTimer) return;
  var tries = 0;
  pollTimer = setInterval(function () {
    tries++;
    if (auth.currentUser) {
      clearInterval(pollTimer); pollTimer = null;
      setBtnSignedIn(auth.currentUser);
      publishIdentity(auth.currentUser);
      return;
    }
    // also check the mirrored token — the popup may have refreshed it late
    var st = readStoredAuth();
    if (st && st.valid && st.writtenAt > Date.now() - 120000) {
      clearInterval(pollTimer); pollTimer = null;
      setBtnSignedIn({ email: st.payload.email, displayName: st.payload.name || null });
      window.AIOR_IS_ADMIN = isAdminEmail(st.payload.email);
      return;
    }
    if (tries > 20) { // 20s without a session → one reload to re-read persistence
      clearInterval(pollTimer); pollTimer = null;
      var hadBtn = authBtn.classList.contains("signed-in");
      if (!hadBtn) location.reload();
    }
  }, 1000);
}

function tryPopup() {
  authBtn.textContent = "Opening Google…";
  startAuthPoll(); // watch for the session from second 1
  signInWithPopup(auth, provider).then(function (cred) {
    // popup returns the credential directly — no return path to fail
    if (cred && cred.user) {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      setBtnSignedIn(cred.user);
      publishIdentity(cred.user);
      redirectFailedOnce = false;
      try { sessionStorage.removeItem("aior_redirect_failed"); } catch (e) {}
    }
  }).catch(function (err) {
    var code = err && err.code ? err.code : "unknown";
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      // tell the user FIRST (popup is the flow that actually works — if Chrome
      // blocked it, allow popups for this site; the redirect fallback often fails
      // on desktop because of 3rd-party cookie blocking)
      showAuthError("auth/popup-blocked",
        "المتصفح حجب نافذة تسجيل الدخول — اسمح بالنوافذ المنبثقة لهذا الموقع (أيقونة صغيرة يمين شريط العنوان) واضغط الزر مرة ثانية.\nYour browser blocked the sign-in popup — allow popups for this site (small icon at the right of the address bar) and click the button again.");
      doRedirect(); // still try redirect as a second chance
      return;
    }
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
      setBtnSignedOut(); // user closed it — no error spam
      return;
    }
    setBtnSignedOut();
    showAuthError(code, "حاول مرة ثانية — أو جرّب المتصفح العادي.");
  });
}

// ---------- FLOW 1: redirect (primary) ----------
function doRedirect() {
  // remember WE initiated a redirect — MIUI/Xiaomi browsers return to a bare URL
  // with no recognizable markers, so cameFromRedirect() alone can miss it
  try { sessionStorage.setItem("aior_went_redirect", "1"); } catch (e) {}
  authBtn.textContent = "Opening Google…";
  startAuthPoll(); // poll from second 1 — catches the session however it lands
  signInWithRedirect(auth, provider).catch(function (err) {
    setBtnSignedOut();
    showAuthError(err && err.code ? err.code : "unknown");
  });
}

authBtn.addEventListener("click", function () {
  if (auth.currentUser) {
    signOutRequested = true; // publishIdentity(null) may now wipe the mirror
    signOut(auth);
    return;
  }
  // PRIMARY = popup on desktop: it completes in first-party context, so Chrome's
  // 3rd-party-cookie blocking can never break it (the redirect return path was
  // the one failing after Google credentials). Redirect stays as the fallback
  // for popup-blocked environments (mobile/embedded browsers).
  if (!isMobile()) { tryPopup(); return; }
  if (redirectFailedOnce) { tryPopup(); return; }
  doRedirect();
});

function isMobile() {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

// returning from the Google redirect: surface errors AND make sure the button
// updates even if onAuthStateChanged fires late
getRedirectResult(auth).then(function (result) {
  var wasRedirect = cameFromRedirect(); // capture BEFORE cleanReturnUrl strips markers
  if (result && result.user) {
    setBtnSignedIn(result.user);
    publishIdentity(result.user);
    redirectFailedOnce = false;
    try { sessionStorage.removeItem("aior_redirect_failed"); } catch (e) {}
  } else if (wasRedirect) {
    // NULL result on a redirect-marked URL: the return-path handshake failed
    // (3rd-party storage blocked — Xiaomi/Android Chrome does this too).
    // Recover:
    redirectFailedOnce = true;
    try { sessionStorage.setItem("aior_redirect_failed", "1"); } catch (e) {}
    // if a mirrored token exists and is unexpired, the sign-in actually
    // SUCCEEDED — Firebase just can't see the session yet; restore the button.
    var st = readStoredAuth();
    if (st && st.valid) {
      setBtnSignedIn({ email: st.payload.email, displayName: st.payload.name || null });
      window.AIOR_IS_ADMIN = isAdminEmail(st.payload.email);
      publishUid({ uid: null, email: st.payload.email });
    } else {
      // no token → the handshake truly failed → poll for a late-landing session
      // every 1s (the redirect return can complete storage seconds later), and
      // one reload at 20s to re-read persistence — exactly like the popup flow
      startAuthPoll();
    }
  }
  cleanReturnUrl(); // AFTER processing — markers must not be stripped early
}).catch(function (err) {
  cleanReturnUrl();
  redirectFailedOnce = true;
  setBtnSignedOut();
  showAuthError(err && err.code ? err.code : "unknown", "اضغط زر الدخول مرة ثانية — بنجرب نافذة منبثقة.");
});

// did we just return from accounts.google.com? (redirect result markers OR our
// own flag — MIUI/Xiaomi returns to a bare URL with no markers at all)
function cameFromRedirect() {
  try { if (sessionStorage.getItem("aior_went_redirect") === "1") return true; } catch (e) {}
  var h = location.hash || "", q = location.search || "";
  return /apiKey=|authuser|oauth_agent|firebaseapp|state=/.test(h + q);
}

// strip redirect markers so a reload can't re-trigger/loop the flow
// (nothing else in app.js/voice.js clears storage on load — verified)
function cleanReturnUrl() {
  try {
    if (cameFromRedirect()) {
      var q = location.search.replace(/([?&])(apiKey|authuser|oauth_agent|state)=[^&]*/g, "").replace(/^\?&/, "?").replace(/[?&]$/, "");
      history.replaceState(null, "", location.pathname + q + location.hash);
      // the return is processed — clear the went-redirect flag (next bare visit
      // is a normal visit, not a redirect return)
      sessionStorage.removeItem("aior_went_redirect");
    }
  } catch (e) {}
}

// instant button restore: while Firebase spins up after the redirect, show the
// signed-in state from the stored token so the user never sees a stale
// "Sign in with Google" button after signing in
(function earlyRestore() {
  var st = readStoredAuth();
  if (st && st.valid) {
    setBtnSignedIn({ email: st.payload.email, displayName: st.payload.name || null });
    window.AIOR_IS_ADMIN = isAdminEmail(st.payload.email);
  }
  // remember across the reload that follows a failed redirect return
  try { if (sessionStorage.getItem("aior_redirect_failed") === "1") redirectFailedOnce = true; } catch (e) {}
})();

onAuthStateChanged(auth, function (user) {
  if (user) {
    setBtnSignedIn(user);
    publishIdentity(user);
  } else {
    setBtnSignedOut();
    // publishIdentity(null) respects signOutRequested / valid tokens (race fix)
    publishIdentity(null);
  }
});

// expose for headless tests
// expose the config for app.js cloud sync (public-by-design web config)
try { window.AIOR_FB_CONFIG = firebaseConfig; } catch (e) {}
window.AIOR_AUTH_DEBUG = {
  flag: function () { return { signOutRequested: signOutRequested, redirectFailedOnce: redirectFailedOnce }; },
  cameFromRedirect: cameFromRedirect,
  readStoredAuth: readStoredAuth,
  tryPopup: tryPopup,
  doRedirect: doRedirect
};
