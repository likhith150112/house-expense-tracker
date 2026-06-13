// ================================================================
// TRACK — auth.js
// Handles: Firebase init, Google sign-in, email/pass auth,
//          login page UI logic, password strength meter
// ================================================================

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

import { firebaseConfig, isConfigured } from './firebase-config.js';

// ── Detect if config is set ───────────────────────────────────
const configNotice = document.getElementById('config-notice');
if (!isConfigured()) {
  if (configNotice) configNotice.hidden = false;
  console.warn('[TRACK] Firebase config not set. Please update firebase-config.js');
}

// ── Init Firebase ─────────────────────────────────────────────
let app, auth;
try {
  app  = getApps().length ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
} catch (e) {
  console.error('[TRACK] Firebase init failed:', e.message);
}

// ── If user already signed in, go to app ─────────────────────
onAuthStateChanged(auth, user => {
  if (user) {
    window.location.href = 'index.html';
  }
});

// ── DOM ───────────────────────────────────────────────────────
const tabSignin   = document.getElementById('tab-signin');
const tabSignup   = document.getElementById('tab-signup');
const paneSignin  = document.getElementById('pane-signin');
const paneSignup  = document.getElementById('pane-signup');
const tabLine     = document.getElementById('tab-underline');

const formSignin  = document.getElementById('form-signin');
const formSignup  = document.getElementById('form-signup');

const siEmail     = document.getElementById('si-email');
const siPass      = document.getElementById('si-pass');
const signinErr   = document.getElementById('signin-error');
const btnEmailSI  = document.getElementById('btn-email-signin');

const suName      = document.getElementById('su-name');
const suEmail     = document.getElementById('su-email');
const suPass      = document.getElementById('su-pass');
const signupErr   = document.getElementById('signup-error');
const btnEmailSU  = document.getElementById('btn-email-signup');

const toggleSiPass = document.getElementById('toggle-si-pass');
const toggleSuPass = document.getElementById('toggle-su-pass');

const passStrBar   = document.getElementById('pass-strength-bar');
const passStrLabel = document.getElementById('pass-strength-label');

const btnGoogleSI  = document.getElementById('btn-google-signin');
const btnGoogleSU  = document.getElementById('btn-google-signup');
const btnForgot    = document.getElementById('btn-forgot');

// ── Tab switching ─────────────────────────────────────────────
function setTab(tab) {
  const isSignin = tab === 'signin';

  tabSignin.classList.toggle('active', isSignin);
  tabSignup.classList.toggle('active', !isSignin);
  tabSignin.setAttribute('aria-selected', isSignin);
  tabSignup.setAttribute('aria-selected', !isSignin);

  paneSignin.classList.toggle('hidden', !isSignin);
  paneSignup.classList.toggle('hidden', isSignin);

  // Slide pill indicator
  const activeTab = isSignin ? tabSignin : tabSignup;
  const tabRect   = activeTab.getBoundingClientRect();
  const rowRect   = activeTab.closest('.tab-row').getBoundingClientRect();
  tabLine.style.width     = tabRect.width + 'px';
  tabLine.style.transform = `translateX(${tabRect.left - rowRect.left - 4}px)`;
}

tabSignin.addEventListener('click', () => setTab('signin'));
tabSignup.addEventListener('click', () => setTab('signup'));

// Init tab indicator on load
requestAnimationFrame(() => setTab('signin'));

// ── Password toggle ───────────────────────────────────────────
function togglePass(input, btn) {
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? '🙈' : '👁';
}
toggleSiPass?.addEventListener('click', () => togglePass(siPass, toggleSiPass));
toggleSuPass?.addEventListener('click', () => togglePass(suPass, toggleSuPass));

// ── Password strength ─────────────────────────────────────────
suPass?.addEventListener('input', () => {
  const v = suPass.value;
  let score = 0;
  if (v.length >= 8)          score++;
  if (/[A-Z]/.test(v))        score++;
  if (/[0-9]/.test(v))        score++;
  if (/[^A-Za-z0-9]/.test(v)) score++;

  const levels = [
    { pct: '0%',  color: 'transparent', label: '' },
    { pct: '25%', color: '#f43f5e',     label: 'Weak' },
    { pct: '50%', color: '#f59e0b',     label: 'Fair' },
    { pct: '75%', color: '#38bdf8',     label: 'Good' },
    { pct: '100%',color: '#10b981',     label: 'Strong 💪' },
  ];
  const lv = levels[score];
  passStrBar.style.width      = lv.pct;
  passStrBar.style.background = lv.color;
  passStrLabel.textContent    = lv.label;
  passStrLabel.style.color    = lv.color;
});

// ── Error display ─────────────────────────────────────────────
function showError(el, msg) {
  el.textContent = msg;
  el.hidden = false;
}
function clearError(el) { el.hidden = true; el.textContent = ''; }

function friendlyError(code) {
  const map = {
    'auth/invalid-email':           'Invalid email address.',
    'auth/user-not-found':          'No account found with this email.',
    'auth/wrong-password':          'Incorrect password. Try again.',
    'auth/email-already-in-use':    'This email is already registered. Sign in instead.',
    'auth/weak-password':           'Password must be at least 8 characters.',
    'auth/popup-closed-by-user':    'Sign-in cancelled.',
    'auth/network-request-failed':  'Network error. Check your connection.',
    'auth/too-many-requests':       'Too many attempts. Wait a moment and try again.',
    'auth/invalid-credential':      'Incorrect email or password.',
  };
  return map[code] || 'Something went wrong. Please try again.';
}

// ── Loading state ─────────────────────────────────────────────
function setLoading(btn, loading) {
  const txt = btn.querySelector('.btn-text');
  const spn = btn.querySelector('.btn-spinner');
  btn.disabled  = loading;
  if (txt) txt.style.opacity = loading ? '0.5' : '1';
  if (spn) spn.hidden = !loading;
}

// ── Particle canvas ───────────────────────────────────────────
(function() {
  const canvas = document.getElementById('bg-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let W, H;
  const resize = () => { W = canvas.width = innerWidth; H = canvas.height = innerHeight; };
  resize(); addEventListener('resize', resize);
  const particles = Array.from({ length: 70 }, () => ({
    x: Math.random() * innerWidth, y: Math.random() * innerHeight,
    r: Math.random() * 1.4 + 0.3, vx: (Math.random()-.5)*0.15, vy: (Math.random()-.5)*0.15,
    life: Math.random(), dl: Math.random()*0.002+0.0005,
    hue: Math.random() > 0.5 ? 263 : 199,
  }));
  (function draw() {
    ctx.clearRect(0,0,W,H);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy; p.life += p.dl;
      if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
      const a = Math.sin(p.life * Math.PI) * 0.55;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2);
      ctx.fillStyle = `hsla(${p.hue},70%,75%,${a})`; ctx.fill();
    });
    requestAnimationFrame(draw);
  })();
})();

// ── Google Sign-In ────────────────────────────────────────────
async function googleSignIn(btn) {
  if (!isConfigured()) { alert('Please set up Firebase config first.'); return; }
  setLoading(btn, true);
  try {
    const provider = new GoogleAuthProvider();
    await signInWithPopup(auth, provider);
    // onAuthStateChanged will redirect
  } catch (err) {
    alert(friendlyError(err.code));
    setLoading(btn, false);
  }
}
btnGoogleSI?.addEventListener('click', () => googleSignIn(btnGoogleSI));
btnGoogleSU?.addEventListener('click', () => googleSignIn(btnGoogleSU));

// ── Email Sign-In ─────────────────────────────────────────────
formSignin?.addEventListener('submit', async e => {
  e.preventDefault();
  if (!isConfigured()) { showError(signinErr, 'Firebase not configured yet.'); return; }
  clearError(signinErr);
  const email = siEmail.value.trim();
  const pass  = siPass.value;
  if (!email || !pass) return;

  setLoading(btnEmailSI, true);
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    // redirect handled by onAuthStateChanged
  } catch (err) {
    showError(signinErr, friendlyError(err.code));
    siPass.classList.add('error');
    setLoading(btnEmailSI, false);
  }
});

siPass?.addEventListener('input', () => siPass.classList.remove('error'));

// ── Email Sign-Up ─────────────────────────────────────────────
formSignup?.addEventListener('submit', async e => {
  e.preventDefault();
  if (!isConfigured()) { showError(signupErr, 'Firebase not configured yet.'); return; }
  clearError(signupErr);
  const name  = suName.value.trim();
  const email = suEmail.value.trim();
  const pass  = suPass.value;
  if (!name || !email || !pass) return;
  if (pass.length < 8) { showError(signupErr, 'Password must be at least 8 characters.'); return; }

  setLoading(btnEmailSU, true);
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(cred.user, { displayName: name });
    // redirect handled by onAuthStateChanged
  } catch (err) {
    showError(signupErr, friendlyError(err.code));
    setLoading(btnEmailSU, false);
  }
});

// ── Forgot password ───────────────────────────────────────────
btnForgot?.addEventListener('click', async () => {
  const email = siEmail.value.trim();
  if (!email) { siEmail.focus(); return; }
  try {
    await sendPasswordResetEmail(auth, email);
    alert(`Password reset email sent to ${email}`);
  } catch (err) {
    alert(friendlyError(err.code));
  }
});

// ── Guest Mode ────────────────────────────────────────────────
document.querySelectorAll('.btn-guest-mode').forEach(btn => {
  btn.addEventListener('click', () => {
    sessionStorage.setItem('track_guest_mode', 'true');
    window.location.href = 'index.html';
  });
});
