import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from '../../story/storyClock.js';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Slider } from '@astryxdesign/core/Slider';
import ClusterPlots from './ClusterPlots.jsx';

function Playback({ last, sampleRate, timeStart, frame, playing, onPlay, onSeek, playDisabled }) {
  const formatTime = (value) => `${(timeStart + value / sampleRate).toFixed(1)} s`;
  const timeWidth = Math.max(formatTime(0).length, formatTime(last).length) + 1;
  return (
    <section className="playback" aria-label="Playback">
      <Button
        size="sm"
        variant="primary"
        label={playing ? 'Pause' : 'Play'}
        isDisabled={playDisabled}
        onClick={onPlay}
      />
      <section className="playback-slider">
        <Slider
          label="Scenario time"
          isLabelHidden
          value={Math.floor(frame)}
          min={0}
          max={last}
          step={1}
          isDisabled={playDisabled}
          onChange={onSeek}
          formatValue={formatTime}
          valueDisplay="none"
        />
      </section>
      <output className="playback-time" style={{ width: `${timeWidth}ch` }}>
        {formatTime(Math.floor(frame))}
      </output>
    </section>
  );
}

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
  const [startFrame, setStartFrame] = useState(0);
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
    const duration = ((last - startFrame) * 1000) / sampleRate;
    const stopProgress = duration > 0 ? startPhaseProgress('Playing paths', duration, start) : null;
    let request;
    function advance(now) {
      const elapsed = (Math.max(0, now - start) * sampleRate) / 1000;
      const next = Math.min(last, startFrame + elapsed);
      setFrame(next);
      if (next < last) request = storyRequestFrame(advance);
      else setPlaying(false);
    }
    request = storyRequestFrame(advance);
    return () => {
      storyCancelFrame(request);
      stopProgress?.();
    };
  }, [last, playing, sampleRate, startFrame, startPhaseProgress]);

  function seek(next) {
    setStartFrame(next);
    setFrame(next);
  }
  function togglePlay() {
    if (!playing) seek(frame >= last ? 0 : frame);
    setPlaying(!playing);
  }

  const status = catalogError
    ? 'Viewer unavailable'
    : !catalog
      ? 'Loading the dataset…'
      : !clusters
        ? 'Loading recorded paths…'
        : null;
  const controls = catalog && (
    <Playback
      last={last}
      sampleRate={sampleRate}
      timeStart={catalog.timeStart ?? 0}
      frame={frame}
      playing={playing}
      onPlay={togglePlay}
      onSeek={seek}
      playDisabled={!ready || opening}
    />
  );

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
            playbackControls={controls}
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
