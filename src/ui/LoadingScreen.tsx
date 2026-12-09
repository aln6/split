import { useSceneStore } from '../state/useSceneStore';
import { requestAudioStart, useAudioState } from '../audio/audioBridge';

export function LoadingScreen() {
  const isSceneReady = useSceneStore((s) => s.isSceneReady);
  const loadingProgress = useSceneStore((s) => s.loadingProgress);
  const audioStatus = useAudioState((s) => s.status);
  const audioStarted = useAudioState((s) => s.startupComplete);
  const isLoading = !isSceneReady || audioStatus === 'checking';

  return (
    <>
      <div
        className={`loading-overlay${isLoading ? '' : ' is-hidden'}`}
        role="status"
        aria-live="polite"
        aria-hidden={!isLoading}
      >
        <div className="loading-wordmark">SPLIT</div>
        <div className="loading-track">
          <div
            className="loading-bar"
            style={{ transform: `scaleX(${Math.max(0.12, loadingProgress)})` }}
          />
        </div>
        <p className="loading-status">
          {isSceneReady && audioStatus === 'checking'
            ? 'Preparing audio...'
            : loadingProgress < 0.85
              ? `Preparing Kerala classroom... ${Math.round(loadingProgress * 100)}%`
              : 'Setting the desk...'}
        </p>
      </div>
      {isSceneReady && audioStatus === 'blocked' && (
        <div className="audio-start-overlay" role="dialog" aria-modal="true" aria-label={audioStarted ? 'Resume audio' : 'Start SPLIT'}>
          <button
            type="button"
            className="menu-btn-primary"
            onClick={(event) => {
              if (event.isTrusted) requestAudioStart();
            }}
          >
            {audioStarted ? 'Tap to Resume Audio' : 'Tap to Start'}
          </button>
        </div>
      )}
    </>
  );
}
