import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_PRIVATE_ROOM_CONFIG,
  isValidNickname,
  isValidRoomCode,
  NICKNAME_MAX_LENGTH,
  normalizeRoomCode,
  ROOM_CODE_LENGTH,
  RoomConfig,
  TurnTimerOption,
} from '../game/protocol';
import { emitGameEvent } from '../audio/gameEvents';
import { useAppStore } from '../state/useAppStore';
import { useMultiplayerStore } from '../state/useMultiplayerStore';
import { buildInvitationUrl, clearInviteRoomParam } from '../online/sessionIdentity';

const TIMER_OPTIONS: readonly { value: TurnTimerOption; label: string }[] = [
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 60, label: '60s' },
  { value: null, label: 'Unlimited' },
];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function OnlineNicknamePanel() {
  const savedNickname = useMultiplayerStore((s) => s.nickname);
  const pendingInviteCode = useMultiplayerStore((s) => s.pendingInviteCode);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const submitNickname = useMultiplayerStore((s) => s.submitNickname);
  const clearError = useMultiplayerStore((s) => s.clearError);
  const setScreen = useAppStore((s) => s.setScreen);

  const [draft, setDraft] = useState(savedNickname);
  const trimmedValid = isValidNickname(draft);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    emitGameEvent('uiClick', { kind: 'primary' });
    submitNickname(draft);
  };

  const handleBack = () => {
    emitGameEvent('uiClick', { kind: 'secondary' });
    clearError();
    if (pendingInviteCode) {
      clearInviteRoomParam();
      useMultiplayerStore.setState({ pendingInviteCode: null });
    }
    setScreen(savedNickname ? 'onlineMenu' : 'main');
  };

  return (
    <main className="menu-panel" aria-label="Enter your nickname">
      <h2 className="menu-heading">PLAYER NAME</h2>
      <p className="bo3-subtitle">
        {pendingInviteCode
          ? `Enter a nickname to join room ${pendingInviteCode}.`
          : 'Choose a display name for online classroom matches.'}
      </p>

      <form className="online-form" onSubmit={handleSubmit}>
        <label className="settings-label" htmlFor="online-nickname-input">
          Nickname (2–16 characters)
        </label>
        <input
          id="online-nickname-input"
          type="text"
          className="online-input"
          value={draft}
          maxLength={NICKNAME_MAX_LENGTH}
          autoFocus
          autoComplete="username"
          placeholder="e.g. Aarav"
          onChange={(e) => {
            if (errorMessage) clearError();
            setDraft(e.target.value);
          }}
        />

        {errorMessage && (
          <p className="online-error-banner" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="menu-actions-row">
          <button type="button" className="menu-btn-secondary" onClick={handleBack}>
            Back
          </button>
          <button
            type="submit"
            className="menu-btn-primary"
            disabled={!trimmedValid}
          >
            Continue
          </button>
        </div>
      </form>
    </main>
  );
}

export function OnlineMenuPanel() {
  const nickname = useMultiplayerStore((s) => s.nickname);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const openNicknameEditor = useMultiplayerStore((s) => s.openNicknameEditor);
  const startQuickMatch = useMultiplayerStore((s) => s.startQuickMatch);
  const clearError = useMultiplayerStore((s) => s.clearError);
  const setScreen = useAppStore((s) => s.setScreen);

  return (
    <main className="menu-panel" aria-label="Online multiplayer menu">
      <h2 className="menu-heading">ONLINE MULTIPLAYER</h2>

      <div className="online-identity-bar">
        <span className="online-identity-name">
          Playing as <strong>{nickname}</strong>
        </span>
        <button
          type="button"
          className="seg-btn"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            openNicknameEditor();
          }}
        >
          Change Name
        </button>
      </div>

      {errorMessage && (
        <p className="online-error-banner" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="mode-list">
        <button
          type="button"
          className="mode-item"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'primary' });
            startQuickMatch();
          }}
        >
          <span className="mode-item-title">Quick Match</span>
          <span className="mode-item-desc">
            Automatically find another available online player.
          </span>
        </button>

        <button
          type="button"
          className="mode-item"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'primary' });
            clearError();
            setScreen('onlineCreate');
          }}
        >
          <span className="mode-item-title">Create Room</span>
          <span className="mode-item-desc">
            Open a private room and share an invite code or link.
          </span>
        </button>

        <button
          type="button"
          className="mode-item"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'primary' });
            clearError();
            setScreen('onlineJoin');
          }}
        >
          <span className="mode-item-title">Join Room</span>
          <span className="mode-item-desc">
            Enter a 6-character code to join a friend&apos;s room.
          </span>
        </button>
      </div>

      <div className="menu-actions-row">
        <button
          type="button"
          className="menu-btn-secondary"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            clearError();
            setScreen('main');
          }}
        >
          Back
        </button>
      </div>
    </main>
  );
}

function QuickMatchElapsed({ startedAtMs }: { startedAtMs: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const sec = Math.max(0, Math.floor((now - startedAtMs) / 1000));
  return (
    <p className="online-search-time" aria-hidden="true">
      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
    </p>
  );
}

export function OnlineQuickMatchPanel() {
  const status = useMultiplayerStore((s) => s.quickMatchStatus);
  const startedAtMs = useMultiplayerStore((s) => s.quickMatchStartedAtMs);
  const opponent = useMultiplayerStore((s) => s.quickMatchOpponent);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const startQuickMatch = useMultiplayerStore((s) => s.startQuickMatch);
  const cancelQuickMatch = useMultiplayerStore((s) => s.cancelQuickMatch);

  const isStopped = status === 'no_show' || status === 'error';

  return (
    <main className="menu-panel" aria-label="Quick Match">
      <h2 className="menu-heading">
        {status === 'found'
          ? 'OPPONENT FOUND'
          : isStopped
            ? 'SEARCH STOPPED'
            : 'SEARCHING FOR OPPONENT'}
      </h2>
      <p className="bo3-subtitle" role="status">
        {status === 'found'
          ? opponent
            ? `Taking your seat across from ${opponent}...`
            : 'Taking your seat...'
          : status === 'no_show'
            ? 'Your opponent did not connect.'
            : status === 'error'
              ? 'The search could not continue.'
              : 'Best of 3 · 30s turns · SPLIT grants an extra turn'}
      </p>

      {status === 'searching' && <QuickMatchElapsed startedAtMs={startedAtMs} />}

      {errorMessage && (
        <p className="online-error-banner" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="menu-actions-row">
        <button
          type="button"
          className="menu-btn-secondary"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            cancelQuickMatch();
          }}
        >
          {isStopped ? 'Back' : 'Cancel'}
        </button>
        {isStopped && (
          <button
            type="button"
            className="menu-btn-primary"
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'primary' });
              startQuickMatch();
            }}
          >
            Search Again
          </button>
        )}
      </div>
    </main>
  );
}

export function OnlineCreatePanel() {
  const isSubmitting = useMultiplayerStore((s) => s.isSubmitting);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const createPrivateRoom = useMultiplayerStore((s) => s.createPrivateRoom);
  const clearError = useMultiplayerStore((s) => s.clearError);
  const setScreen = useAppStore((s) => s.setScreen);

  const [config, setConfig] = useState<RoomConfig>({
    ...DEFAULT_PRIVATE_ROOM_CONFIG,
  });

  return (
    <main className="menu-panel settings-panel-wide" aria-label="Create private room">
      <h2 className="menu-heading">CREATE ROOM</h2>
      <p className="bo3-subtitle">
        <strong>BEST OF 3</strong> · First to win two rounds wins the match.
      </p>

      <div className="settings-list">
        <div className="settings-row settings-row-stack">
          <span className="settings-label">Turn Timer</span>
          <div className="settings-seg">
            {TIMER_OPTIONS.map((opt) => (
              <button
                key={String(opt.value)}
                type="button"
                className={`seg-btn${config.turnTimerSec === opt.value ? ' is-active' : ''}`}
                aria-pressed={config.turnTimerSec === opt.value}
                disabled={isSubmitting}
                onClick={() => {
                  emitGameEvent('uiClick', { kind: 'toggle' });
                  setConfig((prev) => ({ ...prev, turnTimerSec: opt.value }));
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <span className="settings-label">SPLIT Extra Turn</span>
          <div className="settings-seg">
            <button
              type="button"
              className={`seg-btn${config.splitGrantsExtraTurn ? ' is-active' : ''}`}
              aria-pressed={config.splitGrantsExtraTurn}
              disabled={isSubmitting}
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'toggle' });
                setConfig((prev) => ({ ...prev, splitGrantsExtraTurn: true }));
              }}
            >
              Enabled
            </button>
            <button
              type="button"
              className={`seg-btn${!config.splitGrantsExtraTurn ? ' is-active' : ''}`}
              aria-pressed={!config.splitGrantsExtraTurn}
              disabled={isSubmitting}
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'toggle' });
                setConfig((prev) => ({ ...prev, splitGrantsExtraTurn: false }));
              }}
            >
              Disabled
            </button>
          </div>
        </div>
      </div>

      <p className="bo3-equal-note">
        SPLIT rules apply equally to both players.
      </p>

      {errorMessage && (
        <p className="online-error-banner" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="menu-actions-row">
        <button
          type="button"
          className="menu-btn-secondary"
          disabled={isSubmitting}
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            clearError();
            setScreen('onlineMenu');
          }}
        >
          Back
        </button>
        <button
          type="button"
          className="menu-btn-primary"
          disabled={isSubmitting}
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'primary' });
            void createPrivateRoom(config);
          }}
        >
          {isSubmitting ? 'Creating...' : 'Create Room'}
        </button>
      </div>
    </main>
  );
}

export function OnlineJoinPanel() {
  const isSubmitting = useMultiplayerStore((s) => s.isSubmitting);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const pendingInviteCode = useMultiplayerStore((s) => s.pendingInviteCode);
  const joinPrivateRoom = useMultiplayerStore((s) => s.joinPrivateRoom);
  const clearError = useMultiplayerStore((s) => s.clearError);
  const setScreen = useAppStore((s) => s.setScreen);

  const [codeInput, setCodeInput] = useState(pendingInviteCode ?? '');
  const validCode = isValidRoomCode(codeInput);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    emitGameEvent('uiClick', { kind: 'primary' });
    void joinPrivateRoom(codeInput);
  };

  return (
    <main className="menu-panel" aria-label="Join private room">
      <h2 className="menu-heading">JOIN ROOM</h2>
      <p className="bo3-subtitle">
        Enter the 6-character code shared by your friend.
      </p>

      <form className="online-form" onSubmit={handleSubmit}>
        <label className="settings-label" htmlFor="online-room-code-input">
          Room Code
        </label>
        <input
          id="online-room-code-input"
          type="text"
          className="online-input online-code-input"
          value={codeInput}
          maxLength={ROOM_CODE_LENGTH}
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="K7M4X2"
          disabled={isSubmitting}
          onChange={(e) => {
            if (errorMessage) clearError();
            setCodeInput(normalizeRoomCode(e.target.value).slice(0, ROOM_CODE_LENGTH));
          }}
        />

        {errorMessage && (
          <p className="online-error-banner" role="alert">
            {errorMessage}
          </p>
        )}

        <div className="menu-actions-row">
          <button
            type="button"
            className="menu-btn-secondary"
            disabled={isSubmitting}
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'secondary' });
              clearError();
              clearInviteRoomParam();
              setScreen('onlineMenu');
            }}
          >
            Back
          </button>
          <button
            type="submit"
            className="menu-btn-primary"
            disabled={isSubmitting || !validCode}
          >
            {isSubmitting ? 'Joining...' : 'Join Room'}
          </button>
        </div>
      </form>
    </main>
  );
}

export function OnlineLobbyPanel() {
  const snapshot = useMultiplayerStore((s) => s.snapshot);
  const connectionStatus = useMultiplayerStore((s) => s.connectionStatus);
  const errorMessage = useMultiplayerStore((s) => s.errorMessage);
  const noticeMessage = useMultiplayerStore((s) => s.noticeMessage);
  const hostStartMatch = useMultiplayerStore((s) => s.hostStartMatch);
  const leaveRoom = useMultiplayerStore((s) => s.leaveRoom);

  const [copyFeedback, setCopyFeedback] = useState<'code' | 'invite' | null>(null);

  useEffect(() => {
    if (!copyFeedback) return;
    const t = setTimeout(() => setCopyFeedback(null), 2200);
    return () => clearTimeout(t);
  }, [copyFeedback]);

  if (!snapshot) {
    return (
      <main className="menu-panel" aria-label="Connecting to room">
        <h2 className="menu-heading">CONNECTING</h2>
        <p className="bo3-subtitle">Joining private classroom desk...</p>
        <div className="menu-actions-row">
          <button
            type="button"
            className="menu-btn-secondary"
            onClick={() => leaveRoom('onlineMenu')}
          >
            Cancel
          </button>
        </div>
      </main>
    );
  }

  const isHost = snapshot.youRole === 'player1';
  const host = snapshot.players.player1;
  const guest = snapshot.players.player2;
  const canHostStart =
    isHost &&
    snapshot.phase === 'ready' &&
    Boolean(host?.connected) &&
    Boolean(guest?.connected);
  const timerLabel = snapshot.config.turnTimerSec
    ? `${snapshot.config.turnTimerSec}s Timer`
    : 'Unlimited Timer';

  const handleCopyCode = async () => {
    emitGameEvent('uiClick', { kind: 'secondary' });
    const ok = await copyTextSafe(snapshot.roomCode);
    if (ok) setCopyFeedback('code');
  };

  const handleShareInvite = async () => {
    emitGameEvent('uiClick', { kind: 'primary' });
    const inviteUrl = buildInvitationUrl(snapshot.roomCode);
    const shareText = `Join me for a match of SPLIT! Room code: ${snapshot.roomCode}\n${inviteUrl}`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'SPLIT — Room Invitation',
          text: `Join me for a match of SPLIT! Room code: ${snapshot.roomCode}`,
          url: inviteUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    const copied = await copyTextSafe(shareText);
    if (copied) setCopyFeedback('invite');
  };

  return (
    <main className="menu-panel settings-panel-wide" aria-label="Private room lobby">
      <div className="online-lobby-head">
        <div>
          <h2 className="menu-heading">PRIVATE ROOM</h2>
          <p className="online-conn-caption">
            {connectionStatus === 'reconnecting'
              ? 'Reconnecting to server...'
              : snapshot.phase === 'closed'
                ? 'Room closed'
                : snapshot.phase === 'ready'
                  ? 'Both players connected'
                  : 'Waiting for opponent'}
          </p>
        </div>
        <div className="online-code-pill" aria-label={`Room code ${snapshot.roomCode}`}>
          <span>{snapshot.roomCode}</span>
        </div>
      </div>

      <div className="online-share-row">
        <button type="button" className="menu-btn-secondary" onClick={() => void handleCopyCode()}>
          {copyFeedback === 'code' ? 'Code Copied' : 'Copy Code'}
        </button>
        <button type="button" className="menu-btn-secondary" onClick={() => void handleShareInvite()}>
          {copyFeedback === 'invite' ? 'Invite Link Copied' : 'Share Invitation'}
        </button>
      </div>

      <div className="online-players-grid">
        <div className="online-player-slot">
          <div className="online-player-meta">
            <span
              className={`online-status-dot ${host?.connected ? 'is-online' : 'is-offline'}`}
              aria-hidden="true"
            />
            <span className="online-player-name">
              {host?.nickname ?? 'Host'} {isHost ? '(You)' : ''}
            </span>
          </div>
          <span className="online-player-role">
            HOST · {host?.connected ? 'Connected' : 'Disconnected'}
          </span>
        </div>

        <div className="online-player-slot">
          <div className="online-player-meta">
            <span
              className={`online-status-dot ${guest?.connected ? 'is-online' : 'is-waiting'}`}
              aria-hidden="true"
            />
            <span className="online-player-name">
              {guest
                ? `${guest.nickname}${!isHost ? ' (You)' : ''}`
                : 'Waiting for opponent...'}
            </span>
          </div>
          <span className="online-player-role">
            {guest
              ? `OPPONENT · ${guest.connected ? 'Connected' : 'Disconnected'}`
              : 'OPEN SEAT'}
          </span>
        </div>
      </div>

      <div className="online-rules-strip" aria-label="Room settings">
        <span>Best of 3</span>
        <span aria-hidden="true">·</span>
        <span>{timerLabel}</span>
        <span aria-hidden="true">·</span>
        <span>
          SPLIT Extra Turn: {snapshot.config.splitGrantsExtraTurn ? 'On' : 'Off'}
        </span>
      </div>

      {noticeMessage && (
        <p className="online-notice-banner" role="status">
          {noticeMessage}
        </p>
      )}

      {errorMessage && (
        <p className="online-error-banner" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="menu-actions-row">
        <button
          type="button"
          className="menu-btn-secondary"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            leaveRoom('onlineMenu');
          }}
        >
          Leave Room
        </button>

        {isHost ? (
          <button
            type="button"
            className="menu-btn-primary"
            disabled={!canHostStart}
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'primary' });
              hostStartMatch();
            }}
          >
            Start Match
          </button>
        ) : (
          <span className="online-waiting-label" role="status">
            Waiting for host to start...
          </span>
        )}
      </div>
    </main>
  );
}
