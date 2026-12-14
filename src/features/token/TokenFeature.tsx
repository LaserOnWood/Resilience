import { lazy, Suspense, useState } from 'react';
import type { TokenPhrase } from '../../types/game';

const CoinScene = lazy(() => import('./CoinScene'));

interface TokenFeatureProps {
  canReveal: boolean;
  tokenVisible: boolean;
  token: TokenPhrase;
  animate: boolean;
  onReveal: () => void;
  onReroll: () => void;
  onFinish: () => void;
}

/**
 * Affichage et interactions du jeton de Résilience.
 * Rendu 3D (three.js) avec repli sur l'ancien rendu CSS si WebGL est indisponible.
 * Les styles sont conservés dans styles/token.css et styles/three.css.
 */
export default function TokenFeature({
  canReveal,
  tokenVisible,
  token,
  animate,
  onReveal,
  onReroll,
  onFinish,
}: TokenFeatureProps) {
  const [fallback, setFallback] = useState(false);
  const use3d = !fallback;

  return (
    <div className="token-area">
      <button
        type="button"
        disabled={!canReveal}
        onClick={onReveal}
        className={`coin${use3d ? ' coin-3d' : tokenVisible ? ' coin-revealed' : ''}`}
        aria-label={tokenVisible ? 'Jeton révélé' : 'Lancer le jeton pour révéler la phrase'}
        aria-pressed={tokenVisible}
      >
        {use3d ? (
          <span className="coin-scene" aria-hidden="true">
            <Suspense fallback={null}>
              <CoinScene
                revealed={tokenVisible}
                animate={animate}
                onFallback={() => setFallback(true)}
              />
            </Suspense>
          </span>
        ) : (
          <>
            <span className="coin-aura" aria-hidden="true" />
            <span className="coin-particles" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i} className={`coin-particle particle-${i + 1}`} />
              ))}
            </span>
            <span className="coin-rim" aria-hidden="true">
              <span className="coin-face">
                <img
                  src="/images/branding/embleme-resilience-transparent.png"
                  alt=""
                  className="coin-emblem"
                />
                {!tokenVisible && <span className="coin-question">?</span>}
                <span className="coin-inscription">RÉSILIENCE</span>
              </span>
            </span>
          </>
        )}
      </button>

      <p
        className={tokenVisible ? 'token-phrase token-phrase-visible' : 'token-phrase'}
        aria-live="polite"
      >
        {tokenVisible
          ? token.text
          : canReveal
            ? 'Lancez le jeton pour découvrir votre phrase.'
            : 'Révélez les trois cartes avant le jeton.'}
      </p>

      {tokenVisible && (
        <div className="actions">
          <button className="secondary" onClick={onReroll}>
            Relancer le jeton
          </button>
          <button onClick={onFinish}>
            Voir le récapitulatif
          </button>
        </div>
      )}
    </div>
  );
}
