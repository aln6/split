import { useSceneStore } from '../state/useSceneStore';

export function LoadingScreen() {
  const isSceneReady = useSceneStore((s) => s.isSceneReady);
  const loadingProgress = useSceneStore((s) => s.loadingProgress);

  return (
    <div
      className={`loading-overlay${isSceneReady ? ' is-hidden' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={isSceneReady}
    >
      <div className="loading-wordmark">SPLIT</div>
      <div className="loading-track">
        <div
          className="loading-bar"
          style={{ transform: `scaleX(${Math.max(0.12, loadingProgress)})` }}
        />
      </div>
      <p className="loading-status">
        {loadingProgress < 0.85
          ? `Preparing Kerala classroom... ${Math.round(loadingProgress * 100)}%`
          : 'Setting the desk...'}
      </p>
    </div>
  );
}
