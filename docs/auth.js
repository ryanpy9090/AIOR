// AIOR — Sign in with Google (Firebase Auth, project ciscord-4ac24).
// Google provider is enabled there and ryanpy9090.github.io + localhost are
// authorized domains. Session persists automatically (Firebase stores it).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

var app = initializeApp(firebaseConfig);
var auth = getAuth(app);
// persistent sign-in: the account STAYS signed in on this device across tabs,
// restarts and revisits (per-device; sign out on one device doesn't sign out others)
auth.setPersistence(browserLocalPersistence);
var provider = new GoogleAuthProvider();

var authBtn = document.getElementById("authBtn");
var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";

// publish admin flag for app.js — refreshed with the token so it never goes stale
function publishIdentity(user) {
  if (!user) {
    window.AIOR_IS_ADMIN = false;
    try { sessionStorage.removeItem("aior_auth"); } catch (e) {}
    try { localStorage.removeItem("aior_auth"); } catch (e) {}
    return;
  }
  var isAdmin = !!(user.email && user.email.toLowerCase() === ADMIN_EMAIL);
  window.AIOR_IS_ADMIN = isAdmin;
  user.getIdToken().then(function (tok) {
    window.AIOR_IS_ADMIN = isAdmin; // re-confirm after refresh
    // store in BOTH stores: sessionStorage for the instant restore, localStorage
    // so the button + admin tier survive browser restarts (local persistence)
    try { sessionStorage.setItem("aior_auth", JSON.stringify({ token: tok })); } catch (e) {}
    try { localStorage.setItem("aior_auth", JSON.stringify({ token: tok })); } catch (e) {}
  }).catch(function () {});
}
// keep it fresh — the ID token expires after 1h, so refresh the flag every 10 min
setInterval(function () { publishIdentity(auth.currentUser); }, 10 * 60 * 1000);

function setBtnSignedIn(user) {
  var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";
  var isAdmin = user.email && user.email.toLowerCase() === ADMIN_EMAIL;
  var tier = isAdmin ? "👑 Admin" : "Signed in";
  // displayName can be null on some Google accounts — never crash here or the
  // button stays stuck on "Sign in with Google" after a successful sign-in
  var name = (user.displayName || (user.email ? user.email.split("@")[0] : "User")).split(" ")[0];
  authBtn.textContent = "👤 " + name + " · " + tier + " · Sign out";
  authBtn.title = "Signed in as " + user.email + " (tier: " + tier + ") — session stays on THIS device only";
  authBtn.classList.add("signed-in");
  if (isAdmin) authBtn.classList.add("admin");
}

function setBtnSignedOut() {
  // don't wipe a restored signed-in state: if a stored Google token exists
  // (3rd-party storage blocked the Firebase handshake), keep showing signed-in
  try {
    var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
    if (raw) {
      var tok = JSON.parse(raw).token;
      var p = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (p.exp * 1000 > Date.now() && p.email) {
        setBtnSignedIn({ email: p.email, displayName: p.name || null });
        return;
      }
    }
  } catch (e) {}
  authBtn.textContent = "Sign in with Google";
  authBtn.title = "Sign in with your Google account";
  authBtn.classList.remove("signed-in", "admin");
}

authBtn.addEventListener("click", function () {
  if (auth.currentUser) {
    signOut(auth);
    return;
  }
  authBtn.textContent = "Opening Google…";
  // redirect flow: works on mobile + never blocked by popup blockers
  signInWithRedirect(auth, provider).catch(function (err) {
    setBtnSignedOut();
    authBtn.title = "Sign-in failed: " + (err && err.code ? err.code : "unknown");
  });
});

// returning from the Google redirect: surface errors AND make sure the button
// updates even if onAuthStateChanged fires late
getRedirectResult(auth).then(function (result) {
  if (result && result.user) {
    setBtnSignedIn(result.user);
    publishIdentity(result.user);
  }
}).catch(function (err) {
  setBtnSignedOut();
  authBtn.title = "Sign-in failed: " + (err && err.code ? err.code : "unknown") + " — try again or use another browser";
  // surface the error visibly so failures are never silent
  var chat = document.getElementById("chat");
  if (chat) {
    var row = document.createElement("div");
    row.className = "msg ai";
    var b = document.createElement("div");
    b.className = "bubble";
    b.dir = "auto";
    b.textContent = "⚠ Google sign-in failed: " + (err && err.code ? err.code : "unknown") + "\nفشل تسجيل الدخول — حاول مرة ثانية أو استخدم متصفح ثاني.";
    row.appendChild(b); chat.appendChild(row); chat.scrollTop = chat.scrollHeight;
  }
});

// instant button restore: while Firebase spins up after the redirect, show the
// signed-in state from the stored token so the user never sees a stale
// "Sign in with Google" button after signing in
(function earlyRestore() {
  try {
    var raw = sessionStorage.getItem("aior_auth") || localStorage.getItem("aior_auth");
    if (!raw) return;
    var tok = JSON.parse(raw).token;
    var p = JSON.parse(atob(tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    if (p.exp * 1000 > Date.now() && p.email) {
      setBtnSignedIn({ email: p.email, displayName: p.name || null });
    }
  } catch (e) {}
})();

onAuthStateChanged(auth, function (user) {
  if (user) {
    setBtnSignedIn(user);
    publishIdentity(user);
  } else {
    setBtnSignedOut();
    publishIdentity(null);
  }
});
