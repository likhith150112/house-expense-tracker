// ================================================================
// TRACK — firebase-config.js
// ✅ Firebase config connected!
// ================================================================

export const firebaseConfig = {
  apiKey:            "AIzaSyD5EoXtIi6j1w5-ZT1ywqp8MtMc67ASVEI",
  authDomain:        "track-3f2a0.firebaseapp.com",
  projectId:         "track-3f2a0",
  storageBucket:     "track-3f2a0.firebasestorage.app",
  messagingSenderId: "112717178079",
  appId:             "1:112717178079:web:77bba9a9a33034b4f3356a",
  measurementId:     "G-DMLMEG0K6D",
};

// ── Helper: detect if config is still placeholder ──
export function isConfigured() {
  return !firebaseConfig.apiKey.startsWith('PASTE_');
}
