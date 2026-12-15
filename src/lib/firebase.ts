/**
 * Firebase bootstrap. The SDK is loaded lazily (dynamic import) so local-only
 * and demo users never download it. Configuration comes from VITE_FIREBASE_*
 * build-time variables; these are public client identifiers, not secrets.
 * Access control is enforced by firestore.rules on the server.
 */
import type { FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** Cloud sync is available only when the build was given a Firebase config (never in e2e builds). */
export const cloudConfigured =
  env.MODE !== 'e2e' && !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId && firebaseConfig.authDomain);

export interface FirebaseHandles {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let handles: Promise<FirebaseHandles> | null = null;

export function getFirebase(): Promise<FirebaseHandles> {
  if (!cloudConfigured) return Promise.reject(new Error('Cloud sync is not configured for this build.'));
  handles ??= (async () => {
    const [{ initializeApp }, authMod, fsMod] = await Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ]);
    const app = initializeApp(firebaseConfig);
    const siteKey = env.VITE_FIREBASE_APPCHECK_SITE_KEY as string | undefined;
    if (siteKey) {
      const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
    }
    // Sessions persist across restarts (local persistence); popup sign-in works on GitHub Pages.
    const auth = authMod.initializeAuth(app, {
      persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence],
      popupRedirectResolver: authMod.browserPopupRedirectResolver,
    });
    // Firestore's own persistent IndexedDB cache provides offline reads and queued writes.
    const db = fsMod.initializeFirestore(app, {
      localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true,
    });
    if (env.DEV && env.VITE_USE_FIREBASE_EMULATORS === 'true') {
      authMod.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      fsMod.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
    return { app, auth, db };
  })();
  return handles;
}

export async function signInWithGoogle(): Promise<void> {
  const { auth } = await getFirebase();
  const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, provider);
}

export function watchAuth(cb: (user: User | null) => void, onError: (e: Error) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  getFirebase()
    .then(async ({ auth }) => {
      const { onAuthStateChanged } = await import('firebase/auth');
      if (!cancelled) unsub = onAuthStateChanged(auth, cb, onError);
    })
    .catch(onError);
  return () => {
    cancelled = true;
    unsub?.();
  };
}

/**
 * Sign out and wipe this device's offline copy of the ledger (Firestore cache),
 * so the next person using this browser cannot read it. Reloads the app.
 */
export async function signOutAndClear(): Promise<void> {
  const { auth, db } = await getFirebase();
  const [{ signOut }, { terminate, clearIndexedDbPersistence }] = await Promise.all([import('firebase/auth'), import('firebase/firestore')]);
  await signOut(auth);
  await terminate(db);
  try {
    await clearIndexedDbPersistence(db);
  } catch (e) {
    console.warn('[FoundyLedger] Could not clear the offline cache; another tab may still be open.', e instanceof Error ? e.message : '');
  }
  sessionStorage.clear();
  window.location.reload();
}

export function describeAuthError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
    case 'auth/network-request-failed':
      return 'No connection. Connect to the internet to sign in.';
    case 'auth/unauthorized-domain':
      return 'This web address is not authorised for sign-in yet. Add it under Firebase Authentication → Settings → Authorised domains.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled for this Firebase project.';
    default:
      return e instanceof Error ? e.message : 'Sign-in failed. Please try again.';
  }
}
