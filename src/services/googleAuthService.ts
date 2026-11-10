import {
  signInWithPopup,
  signOut,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import { auth, app } from '../firebase';

import firebaseConfig from '../../firebase-applet-config.json';

export { auth, app };

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

const OAUTH_CLIENT_ID = (firebaseConfig as any).oAuthClientId || '645825537601-21ohf690b0bgadekjagmfebvm7ak1amb.apps.googleusercontent.com';

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));

const TOKEN_KEY = 'g_access_token_v2';
const TOKEN_EXPIRY_KEY = 'g_access_token_expires_at_v2';
const USER_KEY = 'g_user_info_v2';

// Flag to track sign-in in progress
let isSigningIn = false;

/**
 * Load Google Identity Services (GIS) script dynamically
 */
export function loadGisScript(): Promise<void> {
  if (typeof window !== 'undefined' && (window as any).google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.getElementById('google-gis-script');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', (e) => reject(e));
      return;
    }
    const script = document.createElement('script');
    script.id = 'google-gis-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = (err) => reject(err);
    document.head.appendChild(script);
  });
}

// Preload GIS script
if (typeof window !== 'undefined') {
  loadGisScript().catch(() => {});
}

/**
 * Request access token directly via Google Identity Services (GIS) Token Client
 * Works on any domain without requiring Firebase Auth authorized domain whitelist
 */
export async function requestGisToken(): Promise<{ user: GoogleUserInfo; accessToken: string }> {
  await loadGisScript();

  return new Promise((resolve, reject) => {
    try {
      const tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
        client_id: OAUTH_CLIENT_ID,
        scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
        callback: async (response: any) => {
          if (response.error) {
            reject(new Error(response.error_description || response.error || 'Lỗi xác thực Google GIS'));
            return;
          }
          if (!response.access_token) {
            reject(new Error('Không nhận được mã truy cập (Access Token) từ Google'));
            return;
          }

          const accessToken = response.access_token;
          const expiresInSec = parseInt(response.expires_in, 10) || 3600;
          const expiresAt = Date.now() + (expiresInSec - 120) * 1000;

          let user: GoogleUserInfo = {
            uid: 'google_user_' + Date.now(),
            email: 'google_user@workspace.com',
            displayName: 'Tài khoản Google',
            photoURL: null,
          };

          try {
            const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (userRes.ok) {
              const uData = await userRes.json();
              user = {
                uid: uData.sub || user.uid,
                email: uData.email || user.email,
                displayName: uData.name || uData.given_name || user.displayName,
                photoURL: uData.picture || null,
              };
            }
          } catch (uErr) {
            console.warn('Google userinfo fetch warning:', uErr);
          }

          cachedAccessToken = accessToken;
          try {
            localStorage.setItem(TOKEN_KEY, accessToken);
            localStorage.setItem(TOKEN_EXPIRY_KEY, String(expiresAt));
            localStorage.setItem(USER_KEY, JSON.stringify(user));
            sessionStorage.setItem(TOKEN_KEY, accessToken);
          } catch {}

          resolve({ user, accessToken });
        },
      });

      tokenClient.requestAccessToken({ prompt: 'consent' });
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Check if the stored Google OAuth access token has expired (or is within 2 mins of expiring)
 */
export function isTokenExpired(): boolean {
  try {
    const raw = localStorage.getItem(TOKEN_EXPIRY_KEY);
    if (!raw) return false;
    const expiresAt = parseInt(raw, 10);
    return isNaN(expiresAt) || Date.now() >= expiresAt;
  } catch {
    return false;
  }
}

/**
 * Clear cached token when expired or unauthorized
 */
export function handleTokenExpired(): void {
  cachedAccessToken = null;
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

// Access token cache with localStorage fallback for long-term retention
let cachedAccessToken: string | null = (() => {
  try {
    if (isTokenExpired()) {
      handleTokenExpired();
      return null;
    }
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
})();

export interface GoogleUserInfo {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export function toGoogleUserInfo(user: User | null): GoogleUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

/**
 * Get current stored Google user info if present in localStorage
 */
export function getStoredGoogleUser(): GoogleUserInfo | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Initialize auth state listener with instant localStorage session restoration.
 */
export const initAuth = (
  onAuthSuccess?: (user: GoogleUserInfo, token: string | null) => void,
  onAuthFailure?: () => void
) => {
  if (isTokenExpired()) {
    handleTokenExpired();
  }

  // 1. Instantly restore cached session from localStorage if present
  const storedUser = getStoredGoogleUser();
  const storedToken = (() => {
    try {
      if (isTokenExpired()) return null;
      return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  })();

  if (storedUser && storedToken && onAuthSuccess) {
    cachedAccessToken = storedToken;
    onAuthSuccess(storedUser, storedToken);
  } else if (storedUser && onAuthSuccess) {
    onAuthSuccess(storedUser, null);
  }

  // 2. Subscribe to Firebase Auth state updates
  return onAuthStateChanged(auth, async (rawUser: User | null) => {
    if (rawUser) {
      const user = toGoogleUserInfo(rawUser)!;
      const token = await getAccessToken();
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(user));
        if (token) localStorage.setItem(TOKEN_KEY, token);
      } catch {}
      if (onAuthSuccess) onAuthSuccess(user, token);
    } else {
      // Check if we still have valid localStorage token before resetting
      const localToken = await getAccessToken();
      if (!localToken && onAuthFailure) {
        cachedAccessToken = null;
        onAuthFailure();
      } else if (storedUser && localToken && onAuthSuccess) {
        onAuthSuccess(storedUser, localToken);
      }
    }
  });
};

/**
 * Perform Google sign-in with popup and obtain access token (with automatic GIS fallback)
 */
export const googleSignIn = async (): Promise<{ user: GoogleUserInfo; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Không nhận được mã truy cập (access token) từ Google Auth');
    }

    cachedAccessToken = credential.accessToken;
    const cleanUser = toGoogleUserInfo(result.user)!;

    // Google OAuth access tokens expire in 3600 seconds (1 hour). Record expiration time.
    const expiresAt = Date.now() + 3480 * 1000;

    try {
      localStorage.setItem(TOKEN_KEY, credential.accessToken);
      localStorage.setItem(TOKEN_EXPIRY_KEY, String(expiresAt));
      localStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
      sessionStorage.setItem(TOKEN_KEY, credential.accessToken);
    } catch {}

    return { user: cleanUser, accessToken: cachedAccessToken };
  } catch (error: any) {
    console.warn('Firebase Auth sign-in error code:', error?.code, error?.message);

    // Fallback to Google Identity Services (GIS) Token Client when domain is unauthorized in Firebase Auth
    if (
      error?.code === 'auth/unauthorized-domain' ||
      error?.code === 'auth/internal-error' ||
      error?.code === 'auth/auth-domain-config-required' ||
      (error?.message && error.message.includes('unauthorized-domain'))
    ) {
      console.info('Domain unauthorized in Firebase Auth. Retrying seamlessly via Google Identity Services...');
      return await requestGisToken();
    }

    if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request'
    ) {
      console.warn('Google sign-in popup closed by user or cancelled');
      throw new Error('Cửa sổ đăng nhập đã bị đóng trước khi hoàn tất.');
    }
    if (error?.code === 'auth/popup-blocked') {
      console.warn('Google sign-in popup was blocked by browser');
      throw new Error('Trình duyệt đã chặn cửa sổ bật lên (popup). Vui lòng cho phép popup để đăng nhập Google.');
    }

    // Secondary fallback to GIS Token Client for any unhandled auth error
    try {
      console.info('Attempting GIS token client fallback...');
      return await requestGisToken();
    } catch (fallbackErr: any) {
      console.warn('GIS fallback warning:', fallbackErr);
      throw error;
    }
  } finally {
    isSigningIn = false;
  }
};

/**
 * Get current in-memory / localStorage access token (auto-clears if expired)
 */
export const getAccessToken = async (): Promise<string | null> => {
  if (isTokenExpired()) {
    handleTokenExpired();
    return null;
  }
  if (!cachedAccessToken) {
    try {
      cachedAccessToken = localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
    } catch {}
  }
  return cachedAccessToken;
};

/**
 * Set access token manually
 */
export const setCachedAccessToken = (token: string | null) => {
  cachedAccessToken = token;
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      handleTokenExpired();
    }
  } catch {}
};

/**
 * Sign out and clear cached token
 */
export const googleSignOut = async (): Promise<void> => {
  try {
    await signOut(auth);
    handleTokenExpired();
    try {
      localStorage.removeItem(USER_KEY);
    } catch {}
  } catch (error) {
    console.warn('Sign out warning:', error);
  }
};
