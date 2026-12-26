import { emitGameEvent } from '../audio/gameEvents';
import { useAppStore } from '../state/useAppStore';
import { useMultiplayerStore } from '../state/useMultiplayerStore';
import logoImg from '../logo.png';
import singleImg from './cards/single.jpg';
import onlineImg from './cards/online.jpg';
import friendImg from './cards/friend.jpg';
import rulesImg from './cards/rules.jpg';

interface HomeCardProps {
  image: string;
  title: string;
  label?: string;
  desc?: string;
  small?: boolean;
  onClick: () => void;
}

function HomeCard({ image, title, label, desc, small, onClick }: HomeCardProps) {
  return (
    <button
      type="button"
      className={`home-card${small ? ' is-small' : ''}`}
      onClick={() => {
        emitGameEvent('uiClick', { kind: 'primary' });
        onClick();
      }}
    >
      <img src={image} alt="" className="home-card-img" decoding="async" draggable={false} />
      <span className="home-card-body">
        {label && <span className="home-card-label">{label}</span>}
        <span className="home-card-title">{title}</span>
        {desc && <span className="home-card-desc">{desc}</span>}
      </span>
      {!small && (
        <span className="home-card-arrow" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </span>
      )}
    </button>
  );
}

export function HomeScreen({
  isRevealed,
  onLocalMatch,
}: {
  isRevealed: boolean;
  onLocalMatch: () => void;
}) {
  const setScreen = useAppStore((s) => s.setScreen);

  return (
    <>
      <button
        type="button"
        className="home-settings"
        aria-label="Settings"
        title="Settings"
        onClick={() => {
          emitGameEvent('uiClick', { kind: 'secondary' });
          setScreen('settings');
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2.4" />
          <circle cx="8" cy="17" r="2.4" />
        </svg>
      </button>

      <main className={`home${isRevealed ? ' is-revealed' : ''}`}>
        <div className="home-hero">
          <img src={logoImg} alt="SPLIT" className="home-logo" decoding="async" />
          <p className="home-tagline">Two hands. One winner.</p>
          <div className="kasavu" aria-hidden="true" />
        </div>

        <nav className="home-grid" aria-label="Main menu">
          <HomeCard
            image={singleImg}
            label="Start here"
            title="Single Player"
            desc="Easy, Medium or Hard"
            onClick={() => setScreen('difficulty')}
          />
          <HomeCard
            image={onlineImg}
            label="Real players"
            title="Online"
            desc="Strangers or friends"
            onClick={() => useMultiplayerStore.getState().openOnlineMultiplayer()}
          />
          <HomeCard
            small
            image={friendImg}
            title="Two Players"
            onClick={onLocalMatch}
          />
          <HomeCard
            small
            image={rulesImg}
            title="How to Play"
            onClick={() => setScreen('howToPlay')}
          />
        </nav>

        <p className="home-foot">The game we grew up playing · V1.2</p>
      </main>
    </>
  );
}
