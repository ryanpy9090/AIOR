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
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

var app = initializeApp(firebaseConfig);
var auth = getAuth(app);
var provider = new GoogleAuthProvider();

var authBtn = document.getElementById("authBtn");

function setBtnSignedIn(user) {
  var ADMIN_EMAIL = "ryan.anabtawi.pc@gmail.com";
  var isAdmin = user.email && user.email.toLowerCase() === ADMIN_EMAIL;
  var tier = isAdmin ? "👑 Admin" : "Basic";
  authBtn.textContent = "👤 " + user.displayName.split(" ")[0] + " · " + tier + " · Sign out";
  authBtn.title = "Signed in as " + user.email + " (tier: " + tier + ") — click to sign out";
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
    // publish a VERIFIED identity: the Firebase ID token (signed by Google,
    // refreshed each session). app.js decodes it to read the email — a forged
    // localStorage email no longer grants admin; the token must be real.
    user.getIdToken().then(function (tok) {
      try {
        localStorage.setItem("aior_auth", JSON.stringify({ token: tok }));
      } catch (e) {}
    }).catch(function () {});
  } else {
    setBtnSignedOut();
    try { localStorage.removeItem("aior_auth"); } catch (e) {}
  }
});
