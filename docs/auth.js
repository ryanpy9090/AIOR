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
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

var app = initializeApp(firebaseConfig);
var auth = getAuth(app);
// session-only persistence: closing the tab/browser signs out — the account
// never stays signed in across devices, other tabs, or after a restart
auth.setPersistence(browserSessionPersistence);
var provider = new GoogleAuthProvider();

var authBtn = document.getElementById("authBtn");
var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";

// publish admin flag for app.js — refreshed with the token so it never goes stale
function publishIdentity(user) {
  if (!user) {
    window.AIOR_IS_ADMIN = false;
    try { localStorage.removeItem("aior_auth"); } catch (e) {}
    return;
  }
  var isAdmin = !!(user.email && user.email.toLowerCase() === ADMIN_EMAIL);
  window.AIOR_IS_ADMIN = isAdmin;
  user.getIdToken().then(function (tok) {
    window.AIOR_IS_ADMIN = isAdmin; // re-confirm after refresh
    try { localStorage.setItem("aior_auth", JSON.stringify({ token: tok })); } catch (e) {}
  }).catch(function () {});
}
// keep it fresh — the ID token expires after 1h, so refresh the flag every 10 min
setInterval(function () { publishIdentity(auth.currentUser); }, 10 * 60 * 1000);

function setBtnSignedIn(user) {
  var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";
  var isAdmin = user.email && user.email.toLowerCase() === ADMIN_EMAIL;
  var tier = isAdmin ? "👑 Admin" : "Signed in";
  authBtn.textContent = "👤 " + user.displayName.split(" ")[0] + " · " + tier + " · Sign out";
  authBtn.title = "Signed in as " + user.email + " (tier: " + tier + ") — session stays on THIS device only";
  authBtn.classList.add("signed-in");
  if (isAdmin) authBtn.classList.add("admin");
}

function setBtnSignedOut() {
  authBtn.textContent = "Sign in with Google";
  authBtn.title = "Sign in with your Google account";
  authBtn.classList.remove("signed-in");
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

// returning from the Google redirect: surface errors on the button
getRedirectResult(auth).catch(function (err) {
  setBtnSignedOut();
  authBtn.title = "Sign-in failed: " + (err && err.code ? err.code : "unknown");
});

onAuthStateChanged(auth, function (user) {
  if (user) {
    setBtnSignedIn(user);
    publishIdentity(user);
  } else {
    setBtnSignedOut();
    publishIdentity(null);
  }
});
