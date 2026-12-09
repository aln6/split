import { useSceneStore } from '../state/useSceneStore';
import logoImg from '../logo.png';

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
      <img src={logoImg} alt="SPLIT" className="loading-logo" decoding="async" />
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
