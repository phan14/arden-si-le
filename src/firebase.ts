import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import {
  initializeAuth,
  getAuth,
  inMemoryPersistence,
  Auth,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize single Firebase app instance
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db = (firebaseConfig as any).firestoreDatabaseId
  ? getFirestore(app, (firebaseConfig as any).firestoreDatabaseId)
  : getFirestore(app);

// Safe Firebase Auth singleton using inMemoryPersistence
// This prevents IndexedDB transaction abort errors in iframe sandboxes
let authInstance: Auth;
try {
  authInstance = getAuth(app);
} catch {
  try {
    authInstance = initializeAuth(app, {
      persistence: inMemoryPersistence,
    });
  } catch {
    authInstance = getAuth(app);
  }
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
