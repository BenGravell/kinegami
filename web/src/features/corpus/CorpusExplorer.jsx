import { useCallback, useEffect, useState } from 'react';
import ClusterPlots from './ClusterPlots.jsx';

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(preference.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  return reduced;
}

function CorpusWorkspace({ catalog, catalogError, representatives, autoplay, startPhaseProgress }) {
  const [Opening, setOpeningComponent] = useState(null);
  const [openingError, setOpeningError] = useState(false);
  const reducedMotion = useReducedMotion();
  const [sequence, setSequence] = useState(() =>
    autoplay && !reducedMotion ? 'opening' : 'playback',
  );
  const [playing, setPlaying] = useState(false);
  const ready = Boolean(representatives?.length && !catalogError);
  const opening = ready && !reducedMotion && sequence === 'opening';
  const finishOpening = useCallback(() => {
    setSequence((phase) => (phase === 'opening' ? 'playback' : phase));
  }, []);

  useEffect(() => {
    if (!opening || Opening) return;
    let active = true;
    import('./CorpusOpening.jsx')
      .then(({ default: component }) => {
        if (active) setOpeningComponent(() => component);
      })
      .catch(() => {
        if (!active) return;
        setOpeningError(true);
        finishOpening();
      });
    return () => {
      active = false;
    };
  }, [opening, Opening, finishOpening]);

  useEffect(() => {
    if (reducedMotion) {
      setSequence(null);
      setPlaying(false);
    } else if (ready && sequence === 'playback') {
      setSequence(null);
      setPlaying(true);
    }
  }, [ready, reducedMotion, sequence]);

  const status = catalogError
    ? 'Viewer unavailable'
    : !catalog
      ? 'Loading the dataset…'
      : !representatives
        ? 'Loading recorded paths…'
        : null;

  return (
    <section className="corpus-workspace" aria-label="Recorded drives">
      {status && (
        <section className="story-corpus-key">
          <p role="status">{status}</p>
        </section>
      )}
      {openingError && <p role="status">Couldn’t load the opening animation.</p>}
      <section
        className="corpus-charts path-story"
        data-loading={!representatives && !catalogError ? '' : undefined}
        data-loading-opening={opening && !Opening ? '' : undefined}
        aria-busy={!catalogError && (!representatives || (opening && !Opening))}
      >
        {ready && (
          <ClusterPlots
            catalog={catalog}
            representatives={representatives}
            playing={playing}
            startPhaseProgress={startPhaseProgress}
            opening={
              opening &&
              Opening && (
                <Opening
                  catalog={catalog}
                  representatives={representatives}
                  onFinish={finishOpening}
                  startPhaseProgress={startPhaseProgress}
                />
              )
            }
          />
        )}
        {catalogError && (
          <p className="error" role="alert">
            {catalogError}
          </p>
        )}
      </section>
    </section>
  );
}

export default function CorpusExplorer(props) {
  return (
    <article className="guided-corpus has-clusters">
      <CorpusWorkspace {...props} />
    </article>
  );
}
