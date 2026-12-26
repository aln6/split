export interface MatchmakingCallbacks {
  onQueued: () => void;
  onMatchFound: (roomCode: string, opponentNickname: string | null) => void;
  onError: (code: string) => void;
}

const HEARTBEAT_INTERVAL_MS = 15000;
const RETRY_DELAYS_MS = [800, 1600, 3200, 5000];

/**
 * Holds a place in the Quick Match queue until a match is found or cancelled.
 * Closing the socket is what removes the player from the server queue.
 */
class MatchmakingClient {
  private ws: WebSocket | null = null;
  private seq = 0;
  private attempt = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  start(params: {
    nickname: string;
    sessionToken: string;
    callbacks: MatchmakingCallbacks;
  }): void {
    this.stop();
    this.attempt = 0;
    this.open(params);
  }

  private open(params: {
    nickname: string;
    sessionToken: string;
    callbacks: MatchmakingCallbacks;
  }): void {
    const seq = ++this.seq;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${window.location.host}/ws/queue`);
    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.seq !== seq) return;
      socket.send(
        JSON.stringify({
          type: 'join_queue',
          nickname: params.nickname,
          sessionToken: params.sessionToken,
        }),
      );
      this.heartbeatTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }));
        }
      }, HEARTBEAT_INTERVAL_MS);
    });

    socket.addEventListener('message', (ev) => {
      if (this.seq !== seq || typeof ev.data !== 'string') return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.type === 'queued') {
        this.attempt = 0;
        params.callbacks.onQueued();
      } else if (msg.type === 'match_found' && typeof msg.roomCode === 'string') {
        this.stop();
        params.callbacks.onMatchFound(
          msg.roomCode,
          typeof msg.opponentNickname === 'string' ? msg.opponentNickname : null,
        );
      } else if (msg.type === 'error') {
        this.stop();
        params.callbacks.onError(typeof msg.code === 'string' ? msg.code : 'server_error');
      }
    });

    socket.addEventListener('close', () => {
      if (this.seq !== seq) return;
      this.clearTimers();
      this.ws = null;
      if (this.attempt >= RETRY_DELAYS_MS.length) {
        params.callbacks.onError('server_unavailable');
        return;
      }
      const delay = RETRY_DELAYS_MS[this.attempt];
      this.attempt += 1;
      this.retryTimer = setTimeout(() => {
        if (this.seq === seq) this.open(params);
      }, delay);
    });
  }

  private clearTimers(): void {
    if (this.heartbeatTimer !== null) clearInterval(this.heartbeatTimer);
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.heartbeatTimer = null;
    this.retryTimer = null;
  }

  stop(): void {
    this.seq += 1;
    this.clearTimers();
    this.ws?.close(1000, 'Leaving queue');
    this.ws = null;
  }
}

export const matchmakingClient = new MatchmakingClient();
