import { HAND_ORDER, useHandStore } from '../state/useHandStore';
import { useGameStore } from '../state/useGameStore';
import { formatMoveLabel } from '../game/ai';

/**
 * Development-only rig & AI diagnostics panel (hidden by default during gameplay).
 */
export function HandDevPanel() {
  if (!import.meta.env.DEV) {
    return null;
  }

  return <HandDevPanelInner />;
}

function HandDevPanelInner() {
  const hands = useGameStore((s) => s.hands);
  const gameMode = useGameStore((s) => s.gameMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const currentPlayer = useGameStore((s) => s.currentPlayer);
  const isAiThinking = useGameStore((s) => s.isAiThinking);
  const isTransitioning = useGameStore((s) => s.isTransitioning);
  const lastAiDecision = useGameStore((s) => s.lastAiDecision);

  const showSkeleton = useHandStore((s) => s.showSkeleton);
  const idleEnabled = useHandStore((s) => s.idleEnabled);
  const devPanelVisible = useHandStore((s) => s.devPanelVisible);

  const toggleSkeleton = useHandStore((s) => s.toggleSkeleton);
  const toggleIdle = useHandStore((s) => s.toggleIdle);
  const toggleDevPanel = useHandStore((s) => s.toggleDevPanel);

  if (!devPanelVisible) {
    return (
      <aside className="dev-panel-collapsed" aria-label="Development tools">
        <button
          type="button"
          className="hud-btn dev-toggle-btn"
          onClick={toggleDevPanel}
        >
          Dev Rig
        </button>
      </aside>
    );
  }

  const aiLifecycle = isAiThinking
    ? 'thinking'
    : isTransitioning && currentPlayer === 'player2'
      ? 'animating'
      : 'idle';

  return (
    <aside className="dev-panel" aria-label="Development tools">
      <div className="dev-panel-header">
        <span className="dev-panel-title">DEV RIG & AI</span>
        <button
          type="button"
          className="dev-mini-btn"
          onClick={toggleDevPanel}
          aria-label="Hide development panel"
        >
          Hide
        </button>
      </div>

      <div className="dev-section">
        <span className="dev-label">
          Match State ({currentPlayer === 'player1' ? 'Player 1' : 'Player 2'})
        </span>
        <div className="dev-hand-grid">
          {HAND_ORDER.map((id) => {
            const h = hands[id];
            const label =
              id === 'player-left'
                ? 'P1 Left'
                : id === 'player-right'
                  ? 'P1 Right'
                  : id === 'opponent-left'
                    ? 'P2 Left'
                    : 'P2 Right';
            return (
              <div key={id} className="dev-chip" aria-label={`${label}: ${h.fingerCount}`}>
                <span>{label}</span>
                <span className="dev-chip-count">{h.fingerCount}</span>
              </div>
            );
          })}
        </div>
      </div>

      {gameMode === 'pvc' && (
        <div className="dev-section">
          <span className="dev-label">
            AI ({difficulty} · {aiLifecycle})
          </span>
          <div className="dev-ai-stats">
            {lastAiDecision ? (
              <>
                <span>
                  Selected: <strong>{formatMoveLabel(lastAiDecision.move)}</strong> (
                  {lastAiDecision.positionClassification}
                  {lastAiDecision.estimatedDtm !== null
                    ? `, DTM ${lastAiDecision.estimatedDtm}`
                    : ''}
                  )
                </span>
                <span>Pos: {lastAiDecision.positionKey}</span>
                <span>Reason: {lastAiDecision.rationale}</span>
                {lastAiDecision.repetitionNote && (
                  <span>Note: {lastAiDecision.repetitionNote}</span>
                )}
                <span>
                  Depth: {lastAiDecision.searchDepth} · Eval:{' '}
                  {lastAiDecision.evaluation} · Nodes:{' '}
                  {lastAiDecision.evaluatedPositions} · Cached:{' '}
                  {lastAiDecision.cachedPositions} ·{' '}
                  {lastAiDecision.decisionTimeMs}ms
                </span>
                {lastAiDecision.candidates.length > 0 && (
                  <div className="dev-ai-candidates">
                    {lastAiDecision.candidates.map((c) => (
                      <div key={c.label} className="dev-ai-cand-row">
                        <span>
                          {c.label}
                          {c.repeatsPosition ? ' ↻' : ''}
                        </span>
                        <span>
                          {c.outcome} ({c.score})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {lastAiDecision.rejectedAlternatives.length > 0 && (
                  <div className="dev-ai-candidates">
                    {lastAiDecision.rejectedAlternatives.slice(0, 3).map((rej) => (
                      <span key={rej.label}>
                        Rejected {rej.label}: {rej.reason}
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span>Waiting for first AI turn...</span>
            )}
          </div>
        </div>
      )}

      <div className="dev-actions-row">
        <button
          type="button"
          className={`dev-mini-btn${showSkeleton ? ' is-active' : ''}`}
          onClick={toggleSkeleton}
          aria-pressed={showSkeleton}
        >
          Skeleton
        </button>
        <button
          type="button"
          className={`dev-mini-btn${idleEnabled ? ' is-active' : ''}`}
          onClick={toggleIdle}
          aria-pressed={idleEnabled}
        >
          Idle
        </button>
        <a
          href="?preview=hand"
          className="dev-mini-btn"
          style={{ textAlign: 'center', textDecoration: 'none' }}
        >
          Inspector
        </a>
      </div>
    </aside>
  );
}
