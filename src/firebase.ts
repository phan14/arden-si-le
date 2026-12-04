import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, doc, getDocFromServer, connectFirestoreEmulator } from 'firebase/firestore';
import {
  initializeAuth,
  getAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  Auth,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize single Firebase app instance
const emulatorAddress = import.meta.env.DEV ? import.meta.env.VITE_FIRESTORE_EMULATOR_HOST : undefined;
export const app = getApps().length > 0 ? getApp() : initializeApp(emulatorAddress
  ? { projectId: 'demo-arden-qa', apiKey: 'demo-key', appId: 'demo-arden-qa' }
  : firebaseConfig);

export const db = !emulatorAddress && (firebaseConfig as any).firestoreDatabaseId
  ? getFirestore(app, (firebaseConfig as any).firestoreDatabaseId)
  : getFirestore(app);

if (emulatorAddress) {
  const [host, port] = emulatorAddress.split(':');
  if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('Emulator must run locally.');
  connectFirestoreEmulator(db, host, Number(port));
}

// Safe Firebase Auth singleton using inMemoryPersistence + browserPopupRedirectResolver
// Prevents IndexedDB / storage errors in iframe sandboxes while supporting signInWithPopup
let authInstance: Auth;
try {
  authInstance = initializeAuth(app, {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch {
  authInstance = getAuth(app);
}

export const auth = authInstance;

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Firebase is currently offline or unreachable. Using local cache.");
    }
    return false;
  }
}
