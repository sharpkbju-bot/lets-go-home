/**
 * Let's go Home v2.00 — Google Firebase Auth & Firestore Cloud Backup Engine
 * Zero-build native ES module loader using official Firebase Modular SDK CDN.
 */
(() => {
  'use strict';

  const FIREBASE_VERSION = '10.14.1';
  const CDN_BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const MANUAL_CONFIG_KEY = 'letsGoHome_v2_firebase_override';

  let sdk = null;
  let firebaseApp = null;
  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubscribeAuth = null;
  let unsubscribeDoc = null;
  let initialized = false;
  let initError = null;

  function isValidConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return false;
    const required = ['apiKey', 'authDomain', 'projectId', 'appId'];
    return required.every((k) => {
      const v = cfg[k];
      return (
        typeof v === 'string' &&
        v.trim().length > 4 &&
        !v.includes('YOUR_') &&
        !v.includes('여기에')
      );
    });
  }

  function loadManualConfig() {
    try {
      const raw = localStorage.getItem(MANUAL_CONFIG_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isValidConfig(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function getEffectiveConfig() {
    const fileCfg = window.LETS_GO_HOME_FIREBASE_CONFIG;
    if (isValidConfig(fileCfg)) {
      return { source: 'file', config: fileCfg };
    }
    const manualCfg = loadManualConfig();
    if (manualCfg) {
      return { source: 'manual', config: manualCfg };
    }
    return { source: 'none', config: null };
  }

  function saveManualConfig(configObj) {
    if (!isValidConfig(configObj)) {
      throw new Error('apiKey, authDomain, projectId, appId 값이 모두 포함된 올바른 Firebase 설정이 필요합니다.');
    }
    localStorage.setItem(MANUAL_CONFIG_KEY, JSON.stringify(configObj));
  }

  function clearManualConfig() {
    localStorage.removeItem(MANUAL_CONFIG_KEY);
  }

  function mapAuthError(err) {
    const code = (err && err.code) || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return '구글 로그인 창이 닫혔습니다. 다시 시도해 주세요.';
    }
    if (code === 'auth/unauthorized-domain') {
      const host = location.hostname || '현재 도메인';
      return `Firebase 콘솔 → Authentication → 설정 → 승인된 도메인에 "${host}"를 추가해 주세요.`;
    }
    if (code === 'auth/network-request-failed') {
      return '인터넷 연결을 확인한 뒤 다시 로그인해 주세요.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'Firebase 콘솔 → Authentication → Sign-in method에서 Google 로그인을 사용 설정해 주세요.';
    }
    if (code === 'auth/invalid-api-key') {
      return 'Firebase API 키가 올바르지 않습니다. firebase-config.js 설정을 확인해 주세요.';
    }
    return (err && err.message) || '구글 로그인 중 오류가 발생했습니다.';
  }

  async function loadSdkModules() {
    if (sdk) return sdk;
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${CDN_BASE}/firebase-app.js`),
      import(`${CDN_BASE}/firebase-auth.js`),
      import(`${CDN_BASE}/firebase-firestore.js`)
    ]);
    sdk = { appMod, authMod, fsMod };
    return sdk;
  }

  function getUserDocRef(uid) {
    return sdk.fsMod.doc(db, 'users', uid, 'letsGoHome', 'v2_state');
  }

  async function init(callbacks = {}) {
    const effective = getEffectiveConfig();
    if (!effective.config) {
      initialized = false;
      initError = null;
      if (callbacks.onStatus) callbacks.onStatus({ configured: false, ready: false });
      return { configured: false, ready: false };
    }

    try {
      const modules = await loadSdkModules();
      const existingApps = modules.appMod.getApps();
      if (existingApps.length > 0) {
        firebaseApp = existingApps[0];
      } else {
        firebaseApp = modules.appMod.initializeApp(effective.config);
      }

      auth = modules.authMod.getAuth(firebaseApp);
      db = modules.fsMod.getFirestore(firebaseApp);

      // Handle mobile redirect sign-in result if returning from Google login page
      try {
        await modules.authMod.getRedirectResult(auth);
      } catch (redirErr) {
        if (callbacks.onAuthError) callbacks.onAuthError(mapAuthError(redirErr));
      }

      if (unsubscribeAuth) unsubscribeAuth();
      unsubscribeAuth = modules.authMod.onAuthStateChanged(auth, (user) => {
        currentUser = user || null;
        if (!currentUser && unsubscribeDoc) {
          unsubscribeDoc();
          unsubscribeDoc = null;
        }
        if (callbacks.onAuthChange) callbacks.onAuthChange(currentUser);
      });

      initialized = true;
      initError = null;
      if (callbacks.onStatus) {
        callbacks.onStatus({ configured: true, ready: true, source: effective.source });
      }
      return { configured: true, ready: true, source: effective.source };
    } catch (err) {
      initialized = false;
      initError = err;
      if (callbacks.onStatus) {
        callbacks.onStatus({
          configured: true,
          ready: false,
          error: (err && err.message) || 'Firebase 초기화 실패 (오프라인 상태일 수 있습니다)'
        });
      }
      return { configured: true, ready: false, error: err };
    }
  }

  async function signInWithGoogle() {
    if (!initialized || !auth || !sdk) {
      throw new Error('Firebase 클라우드 설정이 완료되지 않았습니다. 먼저 Firebase 설정을 입력해 주세요.');
    }
    const provider = new sdk.authMod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const cred = await sdk.authMod.signInWithPopup(auth, provider);
      return cred.user;
    } catch (err) {
      const code = (err && err.code) || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        // Automatic fallback for mobile in-app browsers / strict popup blockers
        await sdk.authMod.signInWithRedirect(auth, provider);
        return null;
      }
      throw new Error(mapAuthError(err));
    }
  }

  async function signOut() {
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
    if (auth && sdk) {
      await sdk.authMod.signOut(auth);
    }
    currentUser = null;
  }

  async function fetchCloudState(uid) {
    if (!initialized || !db || !sdk) return null;
    const snap = await sdk.fsMod.getDoc(getUserDocRef(uid));
    if (!snap.exists()) return null;
    return snap.data();
  }

  async function pushCloudState(uid, payload) {
    if (!initialized || !db || !sdk) {
      throw new Error('클라우드가 아직 연결되지 않았습니다.');
    }
    const cleanPayload = JSON.parse(JSON.stringify(payload));
    cleanPayload.schemaVersion = 2;
    await sdk.fsMod.setDoc(getUserDocRef(uid), cleanPayload, { merge: false });
    return cleanPayload;
  }

  function subscribeCloudState(uid, onRemoteData, onError) {
    if (!initialized || !db || !sdk) return () => {};
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
    unsubscribeDoc = sdk.fsMod.onSnapshot(
      getUserDocRef(uid),
      (snap) => {
        if (!snap.exists()) return;
        if (snap.metadata && snap.metadata.hasPendingWrites) return;
        onRemoteData(snap.data());
      },
      (err) => {
        if (onError) onError(err);
      }
    );
    return unsubscribeDoc;
  }

  window.LetsGoHomeCloud = {
    isConfigured: () => Boolean(getEffectiveConfig().config),
    getEffectiveConfig,
    saveManualConfig,
    clearManualConfig,
    isReady: () => initialized,
    getInitError: () => initError,
    getCurrentUser: () => currentUser,
    init,
    signInWithGoogle,
    signOut,
    fetchCloudState,
    pushCloudState,
    subscribeCloudState
  };
})();
