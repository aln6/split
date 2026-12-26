import { useCinematicStore } from '../cinematics/cinematicStore';
import logoLeft from './logo/left.png';
import logoCrack from './logo/crack.png';
import logoRight from './logo/right.png';

const CAPTIONS = { classroom: 'Last period.', bench: 'Last bench.' } as const;

/** Words over the opening film. The logo arrives whole and cracks apart on the strike. */
export function OpeningTitles() {
  const beat = useCinematicStore((s) => s.openingBeat);
  if (!beat) return null;

  return (
    <div className="opening-titles">
      <div className={`opening-vignette${beat === 'logo' ? ' is-dim' : ''}`} aria-hidden="true" />
      {(beat === 'classroom' || beat === 'bench') && (
        <p key={beat} className="opening-caption">
          {CAPTIONS[beat]}
        </p>
      )}
      <div className={`opening-logo${beat === 'logo' ? ' is-struck' : ''}`} role="img" aria-label="SPLIT" aria-hidden={beat !== 'logo'}>
        <img src={logoLeft} alt="" className="opening-logo-left" />
        <img src={logoRight} alt="" className="opening-logo-right" />
        <img src={logoCrack} alt="" className="opening-logo-crack" />
      </div>
    </div>
  );
}
