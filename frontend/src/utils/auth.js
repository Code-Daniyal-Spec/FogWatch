/**
 * AWS Cognito Hosted UI authentication (OAuth 2.0 Authorization Code Grant with PKCE).
 * Uses sessionStorage exclusively and never blocks Guest / Live Demo access.
 */

const COGNITO_DOMAIN = (import.meta.env.VITE_COGNITO_DOMAIN || '').trim().replace(/\/+$/, '');
const COGNITO_CLIENT_ID = (import.meta.env.VITE_COGNITO_CLIENT_ID || '').trim();
const COGNITO_REDIRECT_URI = (import.meta.env.VITE_COGNITO_REDIRECT_URI || '').trim();

const SESSION_KEY = 'fogwatch_auth_session';
const VERIFIER_KEY = 'fogwatch_pkce_verifier';
const STATE_KEY = 'fogwatch_oauth_state';

function getRedirectUri() {
  if (COGNITO_REDIRECT_URI) {
    return COGNITO_REDIRECT_URI;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomBase64Url(byteLength) {
  const bytes = new Uint8Array(byteLength);
  window.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function sha256Base64Url(input) {
  const encoded = new TextEncoder().encode(input);
  const digest = await window.crypto.subtle.digest('SHA-256', encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;

  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function isAuthConfigured() {
  return Boolean(COGNITO_DOMAIN && COGNITO_CLIENT_ID);
}

export function getSession() {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (session?.exp && Number(session.exp) * 1000 <= Date.now()) {
      window.sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export async function startSignIn() {
  if (!isAuthConfigured()) {
    return {
      ok: false,
      reason: 'not_configured',
      message: 'Cognito auth not configured in this environment — continuing in Guest Demo mode',
    };
  }

  const codeVerifier = generateRandomBase64Url(64);
  const codeChallenge = await sha256Base64Url(codeVerifier);
  const state = generateRandomBase64Url(24);
  const redirectUri = getRedirectUri();

  window.sessionStorage.setItem(VERIFIER_KEY, codeVerifier);
  window.sessionStorage.setItem(STATE_KEY, state);

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: COGNITO_CLIENT_ID,
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    state,
  });

  window.location.assign(`${COGNITO_DOMAIN}/oauth2/authorize?${params.toString()}`);
  return { ok: true };
}

export async function handleAuthCallback() {
  if (typeof window === 'undefined') {
    return { handled: false, user: null, error: null };
  }

  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const returnedState = params.get('state');
  const oauthError = params.get('error');
  const oauthErrorDesc = params.get('error_description');

  if (!code && !oauthError) {
    return { handled: false, user: getSession(), error: null };
  }

  // Strip OAuth callback query parameters immediately so the single-use code cannot be replayed.
  const cleanUrl = `${window.location.pathname}${window.location.hash || ''}`;
  window.history.replaceState({}, document.title, cleanUrl);

  if (oauthError) {
    window.sessionStorage.removeItem(VERIFIER_KEY);
    window.sessionStorage.removeItem(STATE_KEY);
    return {
      handled: true,
      user: getSession(),
      error: oauthErrorDesc || `Sign-in failed (${oauthError}). Continuing in Guest Demo mode.`,
    };
  }

  const expectedState = window.sessionStorage.getItem(STATE_KEY);
  const codeVerifier = window.sessionStorage.getItem(VERIFIER_KEY);
  window.sessionStorage.removeItem(STATE_KEY);
  window.sessionStorage.removeItem(VERIFIER_KEY);

  if (!isAuthConfigured()) {
    return {
      handled: true,
      user: getSession(),
      error: 'Cognito auth not configured in this environment — continuing in Guest Demo mode',
    };
  }

  if (!expectedState || !returnedState || expectedState !== returnedState || !codeVerifier) {
    return {
      handled: true,
      user: getSession(),
      error: 'Sign-in verification state expired. Please try signing in again.',
    };
  }

  try {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: COGNITO_CLIENT_ID,
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: codeVerifier,
    });

    const response = await fetch(`${COGNITO_DOMAIN}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error_description || errData.error || `HTTP ${response.status}`);
    }

    const tokens = await response.json();
    const payload = decodeJwtPayload(tokens.id_token) || {};

    const session = {
      email: payload.email || '',
      name: payload.name || payload.given_name || payload['cognito:username'] || payload.email || 'Signed-in User',
      sub: payload.sub || '',
      exp: payload.exp || null,
      id_token: tokens.id_token || '',
      access_token: tokens.access_token || '',
    };

    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return { handled: true, user: session, error: null };
  } catch (err) {
    console.error('[FogWatch Auth] Token exchange failed:', err);
    return {
      handled: true,
      user: getSession(),
      error: `Unable to complete Cognito sign-in (${err?.message || 'token exchange failed'}). Continuing in Guest Demo mode.`,
    };
  }
}

export function signOut() {
  if (typeof window === 'undefined') return;

  window.sessionStorage.removeItem(SESSION_KEY);
  window.sessionStorage.removeItem(VERIFIER_KEY);
  window.sessionStorage.removeItem(STATE_KEY);

  if (isAuthConfigured()) {
    const params = new URLSearchParams({
      client_id: COGNITO_CLIENT_ID,
      logout_uri: getRedirectUri(),
    });
    window.location.assign(`${COGNITO_DOMAIN}/logout?${params.toString()}`);
  }
}
