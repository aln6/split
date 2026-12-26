import { create } from 'zustand';
import {
  DEFAULT_PRIVATE_ROOM_CONFIG,
  isValidNickname,
  isValidRoomCode,
  normalizeRoomCode,
  RoomConfig,
  RoomSnapshotPayload,
  sanitizeNickname,
  ServerWsMessage,
} from '../game/protocol';
import type { PlayerId } from '../game/rules';
import { useAppStore } from './useAppStore';
import { useGameStore } from './useGameStore';
import {
  createPrivateRoomApi,
  mapOnlineErrorMessage,
  probeRoomApi,
} from '../online/onlineApi';
import {
  ensureOnlineBridgeRegistered,
  handleOnlineBridgeMessage,
  registerOnlineMatchResultCallback,
  resetOnlineMatchBridge,
} from '../online/onlineMatchBridge';
import { matchmakingClient } from '../online/matchmakingClient';
import {
  roomSocketClient,
  type SocketConnectionStatus,
} from '../online/roomSocketClient';
import {
  clearInviteRoomParam,
  getActiveRoomCode,
  getInviteRoomParam,
  getOrCreateSessionToken,
  loadSavedNickname,
  saveNickname,
  setActiveRoomCode,
  setInviteRoomParam,
} from '../online/sessionIdentity';
import { useCinematicStore } from '../cinematics/cinematicStore';

export type PostIdentityTarget = 'onlineMenu' | 'inviteJoin';

export type QuickMatchStatus = 'idle' | 'searching' | 'found' | 'no_show' | 'error';

export interface OnlineMatchStartInfo {
  matchId: string;
  roundId: string;
  roundNumber: number;
  roundStarter: PlayerId;
  scores: { player1: number; player2: number };
  phaseDeadlineMs: number | null;
}

interface MultiplayerState {
  nickname: string;
  sessionToken: string;
  pendingInviteCode: string | null;
  postIdentityTarget: PostIdentityTarget;
  connectionStatus: SocketConnectionStatus;
  isSubmitting: boolean;
  errorMessage: string | null;
  errorCode: string | null;
  noticeMessage: string | null;
  snapshot: RoomSnapshotPayload | null;
  matchStartInfo: OnlineMatchStartInfo | null;
  isMatchResultVisible: boolean;
  quickMatchStatus: QuickMatchStatus;
  quickMatchStartedAtMs: number;
  quickMatchOpponent: string | null;

  initializeInviteFromUrl: () => void;
  openOnlineMultiplayer: () => void;
  openNicknameEditor: () => void;
  submitNickname: (rawNickname: string) => void;
  clearError: () => void;
  createPrivateRoom: (config: RoomConfig) => Promise<void>;
  joinPrivateRoom: (rawCode: string) => Promise<void>;
  updateHostConfig: (partial: Partial<RoomConfig>) => void;
  hostStartMatch: () => void;
  startQuickMatch: () => void;
  cancelQuickMatch: () => void;
  setRematchAccepted: (accepted: boolean) => void;
  retryConnection: () => Promise<void>;
  leaveRoom: (returnTo?: 'onlineMenu' | 'onlineQuickMatch' | 'main') => void;
}

function withRematch(
  players: RoomSnapshotPayload['players'],
  player1Accepted: boolean,
  player2Accepted: boolean,
): RoomSnapshotPayload['players'] {
  return {
    player1: players.player1 && { ...players.player1, rematchAccepted: player1Accepted },
    player2: players.player2 && { ...players.player2, rematchAccepted: player2Accepted },
  };
}

export const useMultiplayerStore = create<MultiplayerState>((set, get) => {
  ensureOnlineBridgeRegistered();
  registerOnlineMatchResultCallback(() => {
    if (get().snapshot?.phase === 'match_end') set({ isMatchResultVisible: true });
  });

  /** Drops a room the server has already ended, without forfeiting or clearing the notice. */
  const abandonRoomLocally = (screen: 'onlineJoin' | 'onlineMenu') => {
    resetOnlineMatchBridge();
    clearInviteRoomParam();
    if (useGameStore.getState().gameMode === 'online') {
      useGameStore.getState().exitToMainMenu();
    }
    useAppStore.getState().setScreen(screen);
  };

  const connectToRoomSocket = (roomCode: string, nickname: string, sessionToken: string) => {
    set({
      errorMessage: null,
      errorCode: null,
      noticeMessage: null,
      connectionStatus: 'connecting',
    });

    roomSocketClient.connect({
      roomCode,
      nickname,
      sessionToken,
      callbacks: {
        onStatusChange: (status, detail) => {
          set((prev) => ({
            connectionStatus: status,
            errorMessage:
              status === 'error'
                ? detail || mapOnlineErrorMessage('server_unavailable')
                : prev.errorMessage,
          }));
          if (status !== 'connected' && useGameStore.getState().gameMode === 'online') {
            useGameStore.getState().setOnlineMovePending(false);
            useGameStore.getState().clearSelection();
          }
        },
        onMessage: (msg: ServerWsMessage) => {
          handleServerMessage(msg);
          handleOnlineBridgeMessage(msg);
        },
        onPermanentClose: (code, reason) => {
          const cur = get();
          if (code === 4003) {
            set({
              errorCode: 'room_full',
              errorMessage: mapOnlineErrorMessage('room_full'),
              snapshot: null,
            });
            abandonRoomLocally('onlineJoin');
          } else if (code === 4004) {
            const msgCode =
              reason.toLowerCase().includes('closed') ? 'room_closed' : 'match_in_progress';
            set({
              errorCode: msgCode,
              errorMessage: mapOnlineErrorMessage(msgCode),
              snapshot: null,
            });
            abandonRoomLocally('onlineJoin');
          } else if (code === 4001) {
            set({
              errorCode: 'superseded',
              errorMessage: 'Connected to this room from another tab or session.',
              snapshot: null,
            });
            abandonRoomLocally('onlineMenu');
          } else if (cur.snapshot) {
            set({ noticeMessage: reason || 'Disconnected from room.' });
          }
        },
      },
    });
  };

  const handleServerMessage = (msg: ServerWsMessage) => {
    const app = useAppStore.getState();

    switch (msg.type) {
      case 'room_snapshot': {
        const snap = msg.snapshot;
        if (!snap.isPrivate && snap.phase === 'closed') {
          // The paired opponent never connected
          get().leaveRoom('onlineQuickMatch');
          set({ quickMatchStatus: 'no_show' });
          return;
        }
        const isMatchStarted =
          snap.phase === 'intro' ||
          snap.phase === 'playing' ||
          snap.phase === 'cinematic' ||
          snap.phase === 'paused_disconnect' ||
          snap.phase === 'round_end' ||
          snap.phase === 'match_end';

        set({
          snapshot: snap,
          isSubmitting: false,
          errorMessage: null,
          errorCode: null,
          isMatchResultVisible: snap.phase === 'match_end' && get().isMatchResultVisible,
          quickMatchStatus: isMatchStarted ? 'idle' : get().quickMatchStatus,
          matchStartInfo: isMatchStarted
            ? {
                matchId: snap.matchId ?? '',
                roundId: snap.roundId ?? '',
                roundNumber: snap.roundNumber,
                roundStarter: snap.roundStarter,
                scores: snap.scores,
                phaseDeadlineMs: snap.phaseDeadlineMs,
              }
            : null,
        });

        if (!isMatchStarted && !snap.isPrivate) {
          if (app.screen !== 'onlineQuickMatch') {
            // Refreshed between pairing and the opponent connecting
            set({ quickMatchStatus: 'found' });
            app.setScreen('onlineQuickMatch');
          }
          return;
        }
        if (!isMatchStarted && app.screen !== 'onlineLobby' && app.screen !== 'playing') {
          setInviteRoomParam(snap.roomCode);
          app.setScreen('onlineLobby');
        }
        return;
      }

      case 'round_started': {
        set((prev) => ({
          isMatchResultVisible: false,
          matchStartInfo: {
            matchId: msg.matchId,
            roundId: msg.roundId,
            roundNumber: msg.roundNumber,
            roundStarter: msg.roundStarter,
            scores: msg.scores,
            phaseDeadlineMs: msg.phaseDeadlineMs,
          },
          snapshot: prev.snapshot
            ? {
                ...prev.snapshot,
                phase: 'intro',
                matchWinner: null,
                finishReason: null,
                reconnectDeadlineMs: null,
                players: withRematch(prev.snapshot.players, false, false),
                matchId: msg.matchId,
                roundId: msg.roundId,
                roundNumber: msg.roundNumber,
                roundStarter: msg.roundStarter,
                scores: msg.scores,
                game: msg.game,
                stateRevision: msg.stateRevision,
                phaseDeadlineMs: msg.phaseDeadlineMs,
                turnDeadlineMs: msg.turnDeadlineMs,
              }
            : null,
        }));
        return;
      }

      case 'move_accepted': {
        set((prev) => {
          if (!prev.snapshot) return prev;
          return {
            snapshot: {
              ...prev.snapshot,
              phase: msg.phase,
              phaseDeadlineMs: msg.phaseDeadlineMs,
              turnDeadlineMs: msg.turnDeadlineMs,
              roundNumber: msg.roundNumber,
              scores: msg.scores,
              matchWinner: msg.matchWinner,
              game: msg.game,
              stateRevision: msg.stateRevision,
            },
          };
        });
        return;
      }

      case 'turn_timeout': {
        set((prev) => {
          if (!prev.snapshot) return prev;
          return {
            snapshot: {
              ...prev.snapshot,
              turnDeadlineMs: msg.turnDeadlineMs,
              stateRevision: msg.stateRevision,
              game: prev.snapshot.game
                ? {
                    ...prev.snapshot.game,
                    currentPlayer: msg.nextPlayer,
                    turnNumber: msg.turnNumber,
                  }
                : null,
            },
          };
        });
        return;
      }

      case 'match_ended': {
        set((prev) => {
          if (!prev.snapshot) return prev;
          return {
            snapshot: {
              ...prev.snapshot,
              phase: 'match_end',
              turnDeadlineMs: null,
              phaseDeadlineMs: null,
              reconnectDeadlineMs: null,
              matchWinner: msg.winner,
              finishReason: msg.reason,
              scores: msg.scores,
              stateRevision: msg.stateRevision,
            },
          };
        });
        return;
      }

      case 'player_presence': {
        set((prev) => {
          if (!prev.snapshot) return prev;
          const target = prev.snapshot.players[msg.role];
          return {
            snapshot: {
              ...prev.snapshot,
              phase: msg.phase,
              reconnectDeadlineMs: msg.reconnectDeadlineMs,
              players: {
                ...prev.snapshot.players,
                [msg.role]: target
                  ? {
                      ...target,
                      connected: msg.connected,
                      rematchAccepted: msg.connected && target.rematchAccepted,
                      disconnectedAtMs: msg.connected ? null : msg.serverNowMs,
                    }
                  : null,
              },
            },
          };
        });
        return;
      }

      case 'rematch_state': {
        set((prev) =>
          prev.snapshot
            ? {
                snapshot: {
                  ...prev.snapshot,
                  players: withRematch(
                    prev.snapshot.players,
                    msg.player1Accepted,
                    msg.player2Accepted,
                  ),
                },
              }
            : prev,
        );
        return;
      }

      case 'player_left': {
        if (msg.reason === 'forfeit') {
          // Their seat is gone for good, so the results panel must not offer a rematch
          set((prev) => {
            const seat = prev.snapshot?.players[msg.role];
            if (!prev.snapshot || !seat) return prev;
            return {
              snapshot: {
                ...prev.snapshot,
                players: {
                  ...prev.snapshot.players,
                  [msg.role]: { ...seat, connected: false, rematchAccepted: false },
                },
              },
            };
          });
          return;
        }
        set((prev) => {
          if (!prev.snapshot) return prev;
          if (msg.role === 'player1') {
            return {
              ...prev,
              noticeMessage: 'Host closed the room.',
              snapshot: {
                ...prev.snapshot,
                phase: 'closed',
              },
            };
          }
          return {
            ...prev,
            noticeMessage: 'Opponent left the room.',
            snapshot: {
              ...prev.snapshot,
              phase: 'waiting',
              players: {
                ...prev.snapshot.players,
                player2: null,
              },
            },
          };
        });
        return;
      }

      case 'error': {
        set({
          isSubmitting: false,
          errorCode: msg.code,
          errorMessage: mapOnlineErrorMessage(msg.code, msg.message),
        });
        return;
      }
    }
  };

  return {
    nickname: loadSavedNickname(),
    sessionToken: getOrCreateSessionToken(),
    pendingInviteCode: null,
    postIdentityTarget: 'onlineMenu',
    connectionStatus: 'idle',
    isSubmitting: false,
    errorMessage: null,
    errorCode: null,
    noticeMessage: null,
    snapshot: null,
    matchStartInfo: null,
    isMatchResultVisible: false,
    quickMatchStatus: 'idle',
    quickMatchStartedAtMs: 0,
    quickMatchOpponent: null,

    initializeInviteFromUrl: () => {
      const rawCode = getInviteRoomParam();
      if (!rawCode) return;

      useCinematicStore.getState().skipOpening();
      const cur = get();
      if (!isValidRoomCode(rawCode)) {
        clearInviteRoomParam();
        set({
          pendingInviteCode: null,
          errorCode: 'invalid_room_code',
          errorMessage: 'The invitation link room code is invalid.',
        });
        useAppStore.getState().setScreen('onlineJoin');
        return;
      }

      set({ pendingInviteCode: rawCode, errorMessage: null, errorCode: null });

      if (!isValidNickname(cur.nickname)) {
        set({ postIdentityTarget: 'inviteJoin' });
        useAppStore.getState().setScreen('onlineNickname');
        return;
      }

      void get().joinPrivateRoom(rawCode);
    },

    openOnlineMultiplayer: () => {
      const cur = get();
      set({ errorMessage: null, errorCode: null, noticeMessage: null });
      if (isValidNickname(cur.nickname)) {
        useAppStore.getState().setScreen('onlineMenu');
      } else {
        set({ postIdentityTarget: 'onlineMenu' });
        useAppStore.getState().setScreen('onlineNickname');
      }
    },

    openNicknameEditor: () => {
      set({
        errorMessage: null,
        errorCode: null,
        postIdentityTarget: 'onlineMenu',
      });
      useAppStore.getState().setScreen('onlineNickname');
    },

    submitNickname: (rawNickname) => {
      const clean = sanitizeNickname(rawNickname);
      if (!isValidNickname(clean)) {
        set({
          errorCode: 'invalid_nickname',
          errorMessage: mapOnlineErrorMessage('invalid_nickname'),
        });
        return;
      }

      saveNickname(clean);
      const { postIdentityTarget, pendingInviteCode } = get();
      set({
        nickname: clean,
        errorMessage: null,
        errorCode: null,
      });

      if (postIdentityTarget === 'inviteJoin' && pendingInviteCode) {
        void get().joinPrivateRoom(pendingInviteCode);
      } else {
        useAppStore.getState().setScreen('onlineMenu');
      }
    },

    clearError: () => set({ errorMessage: null, errorCode: null, noticeMessage: null }),

    createPrivateRoom: async (config = DEFAULT_PRIVATE_ROOM_CONFIG) => {
      const cur = get();
      if (cur.isSubmitting) return;
      if (!isValidNickname(cur.nickname)) {
        set({
          postIdentityTarget: 'onlineMenu',
          errorMessage: mapOnlineErrorMessage('invalid_nickname'),
        });
        useAppStore.getState().setScreen('onlineNickname');
        return;
      }

      set({ isSubmitting: true, errorMessage: null, errorCode: null, noticeMessage: null });
      const res = await createPrivateRoomApi({
        nickname: cur.nickname,
        sessionToken: cur.sessionToken,
        config,
      });

      if (!res.ok) {
        set({
          isSubmitting: false,
          errorCode: res.code,
          errorMessage: res.message,
        });
        return;
      }

      setActiveRoomCode(res.roomCode);
      setInviteRoomParam(res.roomCode);
      connectToRoomSocket(res.roomCode, cur.nickname, cur.sessionToken);
    },

    joinPrivateRoom: async (rawCode) => {
      const cur = get();
      if (cur.isSubmitting) return;

      const code = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(code)) {
        set({
          errorCode: 'invalid_room_code',
          errorMessage: mapOnlineErrorMessage('invalid_room_code'),
        });
        useAppStore.getState().setScreen('onlineJoin');
        return;
      }

      if (!isValidNickname(cur.nickname)) {
        set({
          pendingInviteCode: code,
          postIdentityTarget: 'inviteJoin',
          errorMessage: null,
          errorCode: null,
        });
        useAppStore.getState().setScreen('onlineNickname');
        return;
      }

      set({
        isSubmitting: true,
        pendingInviteCode: code,
        errorMessage: null,
        errorCode: null,
        noticeMessage: null,
      });

      const probe = await probeRoomApi(code);
      if (!probe.ok) {
        clearInviteRoomParam();
        set({
          isSubmitting: false,
          pendingInviteCode: null,
          errorCode: probe.code,
          errorMessage: probe.message,
        });
        useAppStore.getState().setScreen('onlineJoin');
        return;
      }

      const isPossibleReconnect = getActiveRoomCode() === probe.roomCode;
      if (!isPossibleReconnect) {
        if (probe.isFull) {
          clearInviteRoomParam();
          set({
            isSubmitting: false,
            pendingInviteCode: null,
            errorCode: 'room_full',
            errorMessage: mapOnlineErrorMessage('room_full'),
          });
          useAppStore.getState().setScreen('onlineJoin');
          return;
        }

        if (probe.phase !== 'waiting') {
          clearInviteRoomParam();
          set({
            isSubmitting: false,
            pendingInviteCode: null,
            errorCode: 'match_in_progress',
            errorMessage: mapOnlineErrorMessage('match_in_progress'),
          });
          useAppStore.getState().setScreen('onlineJoin');
          return;
        }
      }

      set({ pendingInviteCode: null });
      setActiveRoomCode(probe.roomCode);
      setInviteRoomParam(probe.roomCode);
      connectToRoomSocket(probe.roomCode, cur.nickname, cur.sessionToken);
    },

    updateHostConfig: (partial) => {
      const snap = get().snapshot;
      if (!snap || snap.youRole !== 'player1') return;
      roomSocketClient.send({ type: 'update_room_config', config: partial });
    },

    hostStartMatch: () => {
      const snap = get().snapshot;
      if (!snap || snap.youRole !== 'player1' || snap.phase !== 'ready') return;
      if (!snap.players.player1?.connected || !snap.players.player2?.connected) return;
      roomSocketClient.send({ type: 'start_match' });
    },

    startQuickMatch: () => {
      const { nickname, sessionToken } = get();
      set({
        quickMatchStatus: 'searching',
        quickMatchStartedAtMs: Date.now(),
        quickMatchOpponent: null,
        errorMessage: null,
        errorCode: null,
        noticeMessage: null,
      });
      useAppStore.getState().setScreen('onlineQuickMatch');
      matchmakingClient.start({
        nickname,
        sessionToken,
        callbacks: {
          onQueued: () => set({ quickMatchStatus: 'searching' }),
          onMatchFound: (roomCode, opponentNickname) => {
            set({ quickMatchStatus: 'found', quickMatchOpponent: opponentNickname });
            setActiveRoomCode(roomCode);
            setInviteRoomParam(roomCode);
            connectToRoomSocket(roomCode, nickname, sessionToken);
          },
          onError: (code) =>
            set({
              quickMatchStatus: 'error',
              errorCode: code,
              errorMessage: mapOnlineErrorMessage(code),
            }),
        },
      });
    },

    cancelQuickMatch: () => {
      matchmakingClient.stop();
      get().leaveRoom('onlineMenu');
    },

    setRematchAccepted: (accepted) => {
      roomSocketClient.send({ type: 'request_rematch', accepted });
    },

    retryConnection: async () => {
      const { snapshot, nickname, sessionToken } = get();
      if (!snapshot) return;
      const { roomCode } = snapshot;
      set({ connectionStatus: 'connecting' });
      const probe = await probeRoomApi(roomCode);
      if (get().snapshot?.roomCode !== roomCode) return;
      if (probe.ok) {
        connectToRoomSocket(roomCode, nickname, sessionToken);
      } else if (probe.code === 'room_not_found') {
        get().leaveRoom('onlineMenu');
        set({ errorCode: probe.code, errorMessage: probe.message });
      } else {
        set({ connectionStatus: 'error' });
      }
    },

    leaveRoom: (returnTo = 'onlineMenu') => {
      const snap = get().snapshot;
      if (snap && snap.phase !== 'match_end' && snap.phase !== 'closed') {
        roomSocketClient.send({ type: 'leave_match' });
      }
      roomSocketClient.disconnect(true);
      resetOnlineMatchBridge();
      setActiveRoomCode(null);
      clearInviteRoomParam();
      set({
        snapshot: null,
        matchStartInfo: null,
        pendingInviteCode: null,
        isSubmitting: false,
        errorMessage: null,
        errorCode: null,
        noticeMessage: null,
        connectionStatus: 'idle',
        isMatchResultVisible: false,
        quickMatchStatus: 'idle',
        quickMatchOpponent: null,
      });
      if (useGameStore.getState().gameMode === 'online') {
        useGameStore.getState().exitToMainMenu();
      }
      useAppStore.getState().setScreen(returnTo);
    },
  };
});
