import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
} from '../../story/storyClock.js';
import { useCallback, useEffect, useRef, useState } from 'react';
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

function usePlayback(catalog, frame, setFrame, startPhaseProgress) {
  const [playing, setPlaying] = useState(false);
  const [startFrame, setStartFrame] = useState(0);
  const [dive, setDive] = useState(false);
  const [Dive, setDiveComponent] = useState(null);
  const [preparingDive, setPreparingDive] = useState(false);
  const [diveUnavailable, setDiveUnavailable] = useState(false);
  const [progress, setProgress] = useState(0);
  const currentProgress = useRef(0);
  const reducedMotion = useReducedMotion();
  const last = (catalog?.frames ?? 1) - 1;
  const sampleRate = catalog?.sampleRate ?? 1;

  useEffect(() => {
    if (!playing) return;
    const start = storyNow();
    const duration = ((last - startFrame) * 1000) / sampleRate;
    const stopProgress = duration > 0 ? startPhaseProgress('Playing paths', duration, start) : null;
    let request;
    function advance(now) {
      const elapsed = (Math.max(0, now - start) * sampleRate) / 1000;
      const next = Math.min(last, startFrame + (dive ? elapsed : Math.floor(elapsed)));
      setFrame(next);
      if (next < last) {
        request = storyRequestFrame(advance);
        return;
      }

      setPlaying(false);
    }
    request = storyRequestFrame(advance);
    return () => {
      storyCancelFrame(request);
      stopProgress?.();
    };
  }, [dive, last, playing, sampleRate, setFrame, startFrame, startPhaseProgress]);

  useEffect(() => {
    const from = currentProgress.current;
    const to = dive ? 1 : 0;
    if (from === to) return;
    const start = storyNow();
    const duration = (dive ? 1650 : 780) * Math.abs(to - from);
    const stopProgress = reducedMotion
      ? undefined
      : startPhaseProgress(dive ? 'Moving into 3D' : 'Returning to 2D', duration, start);
    let request;
    function advance(now) {
      const t = reducedMotion ? 1 : Math.min(1, (now - start) / duration);
      const next = from + (to - from) * t;
      currentProgress.current = next;
      setProgress(next);
      if (t < 1) request = storyRequestFrame(advance);
      else {
        stopProgress?.();
        if (dive) {
          setFrame(0);
          if (!reducedMotion) setPlaying(true);
        }
      }
    }
    request = storyRequestFrame(advance);
    return () => {
      storyCancelFrame(request);
      stopProgress?.();
    };
  }, [dive, reducedMotion, setFrame, startPhaseProgress]);

  const onDiveError = useCallback(() => {
    const hadStartedDive = currentProgress.current > 0;
    currentProgress.current = 0;
    setProgress(0);
    setPlaying(false);
    setDive(false);
    setDiveComponent(null);
    setPreparingDive(false);
    setDiveUnavailable(true);
    if (hadStartedDive) setFrame(last);
  }, [last, setFrame]);

  function seek(next) {
    setStartFrame(next);
    setFrame(next);
  }
  function togglePlay() {
    if (!playing) {
      const start = frame >= last ? 0 : frame;
      setStartFrame(start);
      setFrame(start);
    }
    setPlaying(!playing);
  }
  const onDiveReady = useCallback(() => {
    setPreparingDive(false);
    setDive(true);
  }, []);

  const toggleDive = useCallback(() => {
    setPlaying(false);
    if (dive) {
      setDive(false);
      return;
    }
    setStartFrame(0);
    setFrame(0);
    if (Dive) {
      setDive(true);
      return;
    }
    setPreparingDive(true);
    import('./TrajectoryDive.jsx')
      .then(({ default: component }) => setDiveComponent(() => component))
      .catch(onDiveError);
  }, [Dive, dive, onDiveError, setFrame]);

  return {
    playing,
    last,
    sampleRate,
    progress,
    dive,
    Dive,
    preparingDive,
    onDiveReady,
    diveUnavailable,
    isChanging: dive ? progress < 1 : progress > 0,
    seek,
    togglePlay,
    toggleDive,
    onDiveError,
  };
}

export default function CorpusExplorer(props) {
  return (
    <article className="guided-corpus has-clusters">
      <CorpusWorkspace {...props} />
    </article>
  );
}

function CorpusWorkspace({ catalog, catalogError, clusters, autoplay, startPhaseProgress }) {
  const stage = useRef(null);
  const [Opening, setOpeningComponent] = useState(null);
  const [openingError, setOpeningError] = useState(false);
  const reducedMotion = useReducedMotion();
  const [sequence, setSequence] = useState(() => (autoplay && !reducedMotion ? 'grouping' : null));
  const finishOpening = useCallback(() => {
    setSequence((phase) => (phase === 'grouping' ? 'grid' : phase));
  }, []);
  const [draw, setDraw] = useState(null);
  const [frame, setFrame] = useState(0);
  const paths = draw && clusters;

  useEffect(() => {
    if (!clusters) return;
    const sampled = clusters.map(
      ({ members }) => members[Math.floor(Math.random() * members.length)],
    );
    setDraw(sampled);
  }, [clusters]);

  const error = catalogError;
  const shown = paths?.length ?? 0;
  const ready = shown > 0 && !error;
  const playback = usePlayback(catalog, frame, setFrame, startPhaseProgress);
  const { toggleDive } = playback;
  const opening = ready && !reducedMotion && sequence === 'grouping';

  useEffect(() => {
    if (!reducedMotion) return;
    setSequence(null);
  }, [reducedMotion]);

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
    if (sequence !== 'grid' || !ready || reducedMotion) return;
    setSequence(null);
    toggleDive();
  }, [sequence, ready, reducedMotion, startPhaseProgress, toggleDive]);

  useEffect(() => {
    if (!ready || sequence || playback.dive || playback.preparingDive || playback.diveUnavailable)
      return;
    toggleDive();
  }, [
    ready,
    sequence,
    playback.dive,
    playback.preparingDive,
    playback.diveUnavailable,
    toggleDive,
  ]);

  const status = error
    ? 'Viewer unavailable'
    : !catalog
      ? 'Loading the dataset…'
      : !paths
        ? 'Loading recorded paths…'
        : null;
  const controls = catalog && (
    <Playback
      last={playback.last}
      sampleRate={playback.sampleRate}
      timeStart={catalog.timeStart ?? 0}
      frame={frame}
      playing={playback.playing}
      onPlay={() => {
        setSequence(null);
        playback.togglePlay();
      }}
      onSeek={(next) => {
        setSequence(null);
        playback.seek(next);
      }}
      playDisabled={!ready || opening || playback.preparingDive || playback.isChanging}
    />
  );

  return (
    <section className="corpus-workspace" aria-label="Recorded drives">
      {status && (
        <section className="story-corpus-key">
          <p role="status">{status}</p>
        </section>
      )}
      {playback.diveUnavailable && (
        <p className="trajectory-dive-unavailable" role="status">
          This browser couldn’t start 3D playback. The 2D plots are still available.
        </p>
      )}
      {openingError && <p role="status">Couldn’t load the grouping animation.</p>}
      <section
        className="corpus-charts path-story"
        data-loading={!paths && !error ? '' : undefined}
        data-loading-opening={sequence === 'grouping' && opening && !Opening ? '' : undefined}
        ref={stage}
        aria-busy={!error && (!paths || (opening && !Opening))}
      >
        {paths && (
          <ClusterPlots
            catalog={catalog}
            clusters={paths}
            frame={frame}
            progress={playback.progress}
            Dive={playback.Dive}
            onDiveReady={playback.onDiveReady}
            onDiveError={playback.onDiveError}
            playbackControls={controls}
            showPlayback={playback.dive}
            opening={
              opening &&
              Opening && (
                <Opening
                  catalog={catalog}
                  clusters={paths}
                  onFinish={finishOpening}
                  startPhaseProgress={startPhaseProgress}
                />
              )
            }
          />
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </section>
  );
}
