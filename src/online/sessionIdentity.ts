import {
  isValidNickname,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeNickname,
} from '../game/protocol';

const NICKNAME_KEY = 'split-online-nickname-v1';
const SESSION_KEY = 'split-online-session-v1';
const ACTIVE_ROOM_KEY = 'split-online-active-room-v1';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function loadSavedNickname(): string {
  try {
    const raw = localStorage.getItem(NICKNAME_KEY);
    if (!raw) return '';
    const clean = sanitizeNickname(raw);
    return isValidNickname(clean) ? clean : '';
  } catch {
    return '';
  }
}

export function saveNickname(nickname: string): string {
  const clean = sanitizeNickname(nickname);
  try {
    if (isValidNickname(clean)) {
      localStorage.setItem(NICKNAME_KEY, clean);
    }
  } catch {
    // Ignore storage errors in private browsing
  }
  return clean;
}

export function getOrCreateSessionToken(): string {
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing && /^[A-Za-z0-9_-]{20,96}$/.test(existing)) {
      return existing;
    }
  } catch {
    // Ignore storage read failure
  }

  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const token = toBase64Url(bytes);

  try {
    localStorage.setItem(SESSION_KEY, token);
  } catch {
    // Ignore storage write failure
  }
  return token;
}

export function getInviteRoomParam(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room');
  if (!raw) return null;
  return normalizeRoomCode(raw);
}

/** True when this page load is a refresh of a room this player already holds a seat in. */
export function isResumingActiveRoom(): boolean {
  const code = getInviteRoomParam();
  return code !== null && code === getActiveRoomCode();
}

export function clearInviteRoomParam(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('room')) return;
  url.searchParams.delete('room');
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

export function setInviteRoomParam(roomCode: string): void {
  if (typeof window === 'undefined') return;
  const norm = normalizeRoomCode(roomCode);
  if (!isValidRoomCode(norm)) return;
  const url = new URL(window.location.href);
  if (url.searchParams.get('room') === norm) return;
  url.searchParams.set('room', norm);
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

export function buildInvitationUrl(roomCode: string): string {
  if (typeof window === 'undefined') return `/?room=${roomCode}`;
  return `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;
}

export function setActiveRoomCode(roomCode: string | null): void {
  try {
    if (roomCode) {
      localStorage.setItem(ACTIVE_ROOM_KEY, normalizeRoomCode(roomCode));
    } else {
      localStorage.removeItem(ACTIVE_ROOM_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}

export function getActiveRoomCode(): string | null {
  try {
    const raw = localStorage.getItem(ACTIVE_ROOM_KEY);
    return raw ? normalizeRoomCode(raw) : null;
  } catch {
    return null;
  }
}
