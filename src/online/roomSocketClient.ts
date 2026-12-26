import type { ClientWsMessage, ServerWsMessage } from '../game/protocol';

export type SocketConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export interface RoomSocketCallbacks {
  onStatusChange: (status: SocketConnectionStatus, detail?: string) => void;
  onMessage: (msg: ServerWsMessage) => void;
  onPermanentClose: (code: number, reason: string) => void;
}

const VALID_SERVER_TYPES = new Set<ServerWsMessage['type']>([
  'room_snapshot',
  'move_accepted',
  'move_rejected',
  'turn_timeout',
  'round_started',
  'match_ended',
  'player_presence',
  'rematch_state',
  'player_left',
  'pong',
  'error',
]);

function parseServerWsMessage(raw: string): ServerWsMessage | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const type = parsed.type;
    if (typeof type !== 'string' || !VALID_SERVER_TYPES.has(type as ServerWsMessage['type'])) {
      return null;
    }
    return parsed as unknown as ServerWsMessage;
  } catch {
    return null;
  }
}

const PERMANENT_CLOSE_CODES = new Set([4001, 4003, 4004]);
// Spans the server's 30s reconnect grace window
const RECONNECT_DELAYS_MS = [800, 1600, 3200, 5000, 5000, 5000, 5000, 5000];
const HEARTBEAT_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS = 6000;

class RoomSocketClient {
  private ws: WebSocket | null = null;
  private connectionSeq = 0;
  private intentionalClose = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;
  private currentParams: {
    roomCode: string;
    nickname: string;
    sessionToken: string;
    callbacks: RoomSocketCallbacks;
  } | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    // Mobile browsers suspend sockets silently: re-check as soon as we are back
    window.addEventListener('online', () => this.checkNow());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.checkNow();
    });
  }

  private checkNow(): void {
    if (!this.currentParams || this.intentionalClose) return;
    if (this.reconnectTimer !== null || this.ws === null) {
      this.openSocket(true);
    } else {
      this.pingWithTimeout();
    }
  }

  private pingWithTimeout(): void {
    const socket = this.ws;
    const seq = this.connectionSeq;
    if (this.pongTimer !== null) return;
    if (!socket || !this.send({ type: 'ping', clientSentMs: Date.now() })) return;
    this.pongTimer = setTimeout(() => {
      this.pongTimer = null;
      if (this.connectionSeq !== seq) return;
      // Dead link that never fired onclose: abandon it and open a new one
      this.openSocket(true);
      socket.close();
    }, PONG_TIMEOUT_MS);
  }

  private clearPongTimer(): void {
    if (this.pongTimer !== null) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearPongTimer();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private buildWsUrl(roomCode: string): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/room/${encodeURIComponent(roomCode)}`;
  }

  connect(params: {
    roomCode: string;
    nickname: string;
    sessionToken: string;
    callbacks: RoomSocketCallbacks;
  }): void {
    this.disconnect(false);
    this.intentionalClose = false;
    this.reconnectAttempt = 0;
    this.currentParams = params;
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    const params = this.currentParams;
    if (!params) return;

    this.clearTimers();
    this.connectionSeq += 1;
    const seq = this.connectionSeq;

    params.callbacks.onStatusChange(isReconnect ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.buildWsUrl(params.roomCode));
    } catch {
      params.callbacks.onStatusChange('error', 'Failed to initialize WebSocket connection.');
      return;
    }
    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.connectionSeq !== seq || this.intentionalClose) {
        try {
          socket.close(1000);
        } catch {
          // Ignore close error
        }
        return;
      }
      this.reconnectAttempt = 0;
      params.callbacks.onStatusChange('connected');
      this.send({
        type: 'join_room',
        nickname: params.nickname,
        sessionToken: params.sessionToken,
      });

      this.heartbeatTimer = setInterval(() => {
        if (this.connectionSeq === seq && socket.readyState === WebSocket.OPEN) {
          this.pingWithTimeout();
        }
      }, HEARTBEAT_INTERVAL_MS);
    });

    socket.addEventListener('message', (ev) => {
      if (this.connectionSeq !== seq || this.intentionalClose) return;
      this.clearPongTimer();
      if (typeof ev.data !== 'string') return;
      const msg = parseServerWsMessage(ev.data);
      if (msg) {
        params.callbacks.onMessage(msg);
      }
    });

    socket.addEventListener('close', (ev) => {
      if (this.connectionSeq !== seq) return;
      this.clearTimers();
      this.ws = null;

      if (this.intentionalClose) {
        params.callbacks.onStatusChange('disconnected');
        return;
      }

      if (PERMANENT_CLOSE_CODES.has(ev.code) || ev.code === 1000) {
        this.currentParams = null;
        params.callbacks.onStatusChange('disconnected', ev.reason || undefined);
        params.callbacks.onPermanentClose(ev.code, ev.reason);
        return;
      }

      if (this.reconnectAttempt >= RECONNECT_DELAYS_MS.length) {
        params.callbacks.onStatusChange('error', 'Connection lost. Please try rejoining.');
        return;
      }

      const delay = RECONNECT_DELAYS_MS[this.reconnectAttempt];
      this.reconnectAttempt += 1;
      params.callbacks.onStatusChange('reconnecting');
      this.reconnectTimer = setTimeout(() => {
        if (this.connectionSeq === seq && !this.intentionalClose) {
          this.openSocket(true);
        }
      }, delay);
    });

    socket.addEventListener('error', () => {
      if (this.connectionSeq !== seq || this.intentionalClose) return;
      // Close handler manages reconnect transitions cleanly
    });
  }

  send(msg: ClientWsMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  disconnect(notifyStatus = true): void {
    this.intentionalClose = true;
    this.connectionSeq += 1;
    this.clearTimers();

    const prevCallbacks = this.currentParams?.callbacks;
    this.currentParams = null;

    if (this.ws) {
      try {
        if (
          this.ws.readyState === WebSocket.OPEN ||
          this.ws.readyState === WebSocket.CONNECTING
        ) {
          this.ws.close(1000, 'Client disconnect');
        }
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }

    if (notifyStatus && prevCallbacks) {
      prevCallbacks.onStatusChange('disconnected');
    }
  }
}

export const roomSocketClient = new RoomSocketClient();
