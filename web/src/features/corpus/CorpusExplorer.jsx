import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from '../../story/storyClock.js';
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

function CorpusWorkspace({ catalog, catalogError, clusters, autoplay, startPhaseProgress }) {
  const [Opening, setOpeningComponent] = useState(null);
  const [openingError, setOpeningError] = useState(false);
  const reducedMotion = useReducedMotion();
  const [sequence, setSequence] = useState(() =>
    autoplay && !reducedMotion ? 'grouping' : 'playback',
  );
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = (catalog?.frames ?? 1) - 1;
  const sampleRate = catalog?.sampleRate ?? 1;
  const ready = Boolean(clusters?.length && !catalogError);
  const opening = ready && !reducedMotion && sequence === 'grouping';
  const finishOpening = useCallback(() => {
    setSequence((phase) => (phase === 'grouping' ? 'playback' : phase));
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

  useEffect(() => {
    if (!playing) return;
    const start = storyNow();
    const duration = (last * 1000) / sampleRate;
    const stopProgress = duration > 0 ? startPhaseProgress('Playing paths', duration, start) : null;
    let request;
    function advance(now) {
      const elapsed = (Math.max(0, now - start) * sampleRate) / 1000;
      const next = Math.min(last, elapsed);
      setFrame(next);
      if (next < last) request = storyRequestFrame(advance);
      else setPlaying(false);
    }
    request = storyRequestFrame(advance);
    return () => {
      storyCancelFrame(request);
      stopProgress?.();
    };
  }, [last, playing, sampleRate, startPhaseProgress]);

  const status = catalogError
    ? 'Viewer unavailable'
    : !catalog
      ? 'Loading the dataset…'
      : !clusters
        ? 'Loading recorded paths…'
        : null;

  return (
    <section className="corpus-workspace" aria-label="Recorded drives">
      {status && (
        <section className="story-corpus-key">
          <p role="status">{status}</p>
        </section>
      )}
      {openingError && <p role="status">Couldn’t load the grouping animation.</p>}
      <section
        className="corpus-charts path-story"
        data-loading={!clusters && !catalogError ? '' : undefined}
        data-loading-opening={opening && !Opening ? '' : undefined}
        aria-busy={!catalogError && (!clusters || (opening && !Opening))}
      >
        {ready && (
          <ClusterPlots
            catalog={catalog}
            clusters={clusters}
            frame={frame}
            opening={
              opening &&
              Opening && (
                <Opening
                  catalog={catalog}
                  clusters={clusters}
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
