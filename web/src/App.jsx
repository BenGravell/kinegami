import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
  setPaused as setStoryPaused,
} from './storyClock.js';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { ArrowLeft, ArrowRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import CoverTrajectories from './CoverTrajectories.jsx';
import useStoryCorpus from './useStoryCorpus.js';
import { preloadStory } from './preloadStory.js';

const CorpusExplorer = lazy(() => import('./CorpusExplorer.jsx'));
const PrimitiveExplorer = lazy(() => import('./PrimitiveExplorer.jsx'));
const RolloutDictionary = lazy(() => import('./RolloutDictionary.jsx'));

const datasetPhases = {
  'Organizing paths': [0, 0.4],
  'Highlighting path groups': [0.4, 0.6],
  'Moving into 3D': [0.6, 0.7],
  'Playing paths': [0.7, 1],
};

class FigureBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="alert">
          Couldn’t load the interactive figure.{' '}
          <Button label="Reload page" onClick={() => window.location.reload()} />
        </p>
      );
    }
    return this.props.children;
  }
}

const chapters = [
  {
    id: 'cover',
    label: 'Cover',
    title: 'Kinegami',
    introduction: 'Folding vehicle motion into a compact space.',
  },
  {
    id: 'dataset',
    label: 'Dataset and paths',
    title: 'A Forest of Journeys',
    introduction: 'How do real vehicles move? Argoverse 2 Motion Forecasting data tells us.',
  },
  {
    id: 'cubics',
    label: 'Cubic actions',
    title: 'Eight Little Numbers',
  },
  {
    id: 'planning',
    label: 'Motion planning',
    title: 'The Roads Not Yet Taken',
    introduction:
      'The dictionaries use 5-second windows from every eligible trajectory. Change the batch size to see how much of the corpus each dictionary can reproduce. Each batch size has its own k-means fit. Below the coverage map, change the starting speed to see how those candidates roll out.',
  },
];

const cubicBeats = [
  {
    id: 'simple',
    title: 'Too simple',
    model: 'Linear actions',
    reading: 'A straight line keeps the trend and drops faster changes.',
    introduction:
      'A fixed slope can miss a driver easing off the brake or straightening out after a turn.',
  },
  {
    id: 'complex',
    title: 'Too complex',
    model: 'Degree-twenty actions',
    reading: 'The fit follows small fluctuations and still leaves gaps at some recorded samples.',
    introduction:
      'A degree-twenty fit is sensitive to individual readings. More coefficients also raise the cost of sampling and simulating candidate maneuvers.',
  },
  {
    id: 'just-right',
    title: 'Just right',
    model: 'Cubic actions',
    reading: 'Eight coefficients give the fitted curves room to bend through a maneuver.',
    introduction:
      'The cubic fit uses four coefficients each for acceleration and curvature. Both rollouts start from the same pose and speed to isolate the effect of the fit.',
  },
];

function ChapterNotes({ id }) {
  switch (id) {
    case 'dataset':
      return (
        <div className="story-note">
          <p>
            Here we chunk 80,000+ recorded trajectories into 5-second windows, transform them so
            they start at a shared origin and heading, mirror trajectories that turn right so they
            all turn left, then slice the paths into a few groups of similar shapes. The bold paths
            are representatives from each group. The gray hull encloses all recorded paths.
          </p>
          <p>
            <a href="https://www.argoverse.org/av2.html">About Argoverse 2 Motion Forecasting</a>
          </p>
        </div>
      );
    default:
      return null;
  }
}

function readRoute() {
  const [route, beat] = window.location.hash.slice(1).split('/');
  const id = route;
  const page = chapters.some((chapter) => chapter.id === id) ? id : chapters[0].id;
  return {
    page,
    beat:
      page === 'cubics'
        ? Math.max(
            0,
            cubicBeats.findIndex((scene) => scene.id === beat),
          )
        : 0,
  };
}

export default function App() {
  const [{ page, beat, autoplay }, setRoute] = useState(readRoute);
  useEffect(() => {
    void preloadStory();
  }, []);
  const heading = useRef(null);
  const prose = useRef(null);
  const phaseProgress = useRef(null);
  const stopActiveProgress = useRef(null);
  const [playbackComplete, setPlaybackComplete] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [playbackRun, setPlaybackRun] = useState(0);
  const index = chapters.findIndex(({ id }) => id === page);
  const chapter = chapters[index];
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const cover = page === 'cover';
  const cubicScene = page === 'cubics' ? cubicBeats[beat] : null;
  const nextBeat = cubicScene ? cubicBeats[beat + 1] : null;
  const previousBeat = cubicScene ? cubicBeats[beat - 1] : null;
  const previousRoute = previousBeat
    ? `cubics/${previousBeat.id}`
    : previous?.id === 'cubics'
      ? `cubics/${cubicBeats.at(-1).id}`
      : previous?.id;
  const nextRoute = nextBeat ? `cubics/${nextBeat.id}` : next?.id;
  const advanceBeat = useCallback(() => {
    const current = readRoute();
    if (current.page !== 'cubics' || current.beat !== beat) return;
    window.history.replaceState(window.history.state, '', `#cubics/${nextBeat.id}`);
    setRoute({ ...readRoute(), autoplay: true });
  }, [beat, nextBeat]);
  const dataset = page === 'dataset';
  const { catalog, clusters, catalogError, clusterError } = useStoryCorpus(page);
  const startPhaseProgress = useCallback(
    (label, duration, start = storyNow()) => {
      if (!autoplay) return () => {};
      const phases =
        page === 'dataset'
          ? datasetPhases
          : page === 'cubics' && label === 'Comparing action models'
            ? { [label]: [beat / cubicBeats.length, (beat + 1) / cubicBeats.length] }
            : {};
      const range = phases[label];
      if (!range) return () => {};
      stopActiveProgress.current?.();
      const meter = phaseProgress.current;
      meter.setAttribute('aria-label', 'Chapter playback progress');
      meter.value = range[0];
      meter.hidden = false;
      setPlaybackComplete(false);
      let request = storyRequestFrame(update);
      function update(now) {
        const fraction = Math.min(1, Math.max(0, (now - start) / duration));
        meter.value = range[0] + (range[1] - range[0]) * fraction;
        if (fraction < 1) request = storyRequestFrame(update);
        else if (range[1] === 1) setPlaybackComplete(true);
      }
      function stop() {
        if (stopActiveProgress.current !== stop) return;
        storyCancelFrame(request);
        if (range[1] === 1 && storyNow() - start >= duration) {
          meter.value = 1;
          setPlaybackComplete(true);
        }
        stopActiveProgress.current = null;
      }
      stopActiveProgress.current = stop;
      return stop;
    },
    [autoplay, beat, page],
  );

  useEffect(() => {
    function navigate() {
      setStoryPaused(false);
      setPlaying(false);
      setPlaybackComplete(true);
      setRoute(readRoute());
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  function navigateNext(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    if (!nextRoute) return;
    setPlaybackComplete(
      !['dataset', 'cubics'].includes(nextRoute.split('/')[0]) ||
        nextRoute === 'cubics/just-right' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    setStoryPaused(false);
    setPlaying(
      ['dataset', 'cubics'].includes(nextRoute.split('/')[0]) &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    window.history.pushState(null, '', `#${nextRoute}`);
    setRoute({ ...readRoute(), autoplay: true });
  }

  function navigatePrevious(event) {
    if (previousRoute !== 'dataset') return;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPlaybackComplete(reducedMotion);
    setStoryPaused(false);
    setPlaying(!reducedMotion);
    window.history.pushState(null, '', '#dataset');
    setRoute({ ...readRoute(), autoplay: true });
  }

  useEffect(() => {
    if (playbackComplete) setPlaying(false);
  }, [playbackComplete]);

  function toggleStoryPlayback() {
    if (playing) {
      setStoryPaused(true);
      setPlaying(false);
    } else {
      setStoryPaused(false);
      if (!autoplay || playbackComplete) {
        setPlaybackComplete(false);
        setPlaybackRun((run) => run + 1);
        setRoute((route) => ({ ...route, autoplay: true }));
      }
      setPlaying(true);
    }
  }

  useEffect(() => {
    if (!window.location.hash) return;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    prose.current?.scrollTo(0, 0);
    if (page === 'cubics') window.scrollTo(0, 0);
  }, [page, beat]);

  return (
    <article className="story">
      <header className="story-header">
        <a className="story-brand" href="#cover">
          Kinegami
        </a>
        <nav className="story-contents" aria-label="Story chapters">
          <ol>
            {chapters.map(({ id, title }) => (
              <li key={id}>
                <Button
                  label={title}
                  variant="ghost"
                  href={`#${id}`}
                  aria-current={id === page ? 'step' : undefined}
                />
              </li>
            ))}
          </ol>
        </nav>
        <nav className="story-actions" aria-label="Story navigation">
          <Button
            label="Skip to beginning"
            isIconOnly
            variant="primary"
            size="lg"
            href={!cover ? '#cover' : undefined}
            isDisabled={cover}
            icon={<Icon icon={SkipBack} color="inherit" />}
          />
          <Button
            className="story-previous"
            label="Previous"
            isIconOnly
            variant="primary"
            size="lg"
            href={previousRoute ? `#${previousRoute}` : undefined}
            isDisabled={!previousRoute}
            onClick={navigatePrevious}
            icon={<Icon icon={ArrowLeft} color="inherit" />}
          />
          <Button
            className="story-playback"
            label={playing ? 'Pause' : 'Play'}
            isIconOnly
            variant="primary"
            size="lg"
            isDisabled={!['dataset', 'cubics'].includes(page)}
            onClick={toggleStoryPlayback}
            icon={<Icon icon={playing ? Pause : Play} color="inherit" />}
          />
          <Button
            className={`story-next${playbackComplete && nextRoute ? ' story-next-prompt' : ''}`}
            label="Next"
            isIconOnly
            variant="primary"
            size="lg"
            href={nextRoute ? `#${nextRoute}` : undefined}
            isDisabled={!nextRoute}
            onClick={navigateNext}
            icon={<Icon icon={ArrowRight} color="inherit" />}
          />
          <Button
            label="Skip to end"
            isIconOnly
            variant="primary"
            size="lg"
            href={nextRoute ? `#${chapters.at(-1).id}` : undefined}
            isDisabled={!nextRoute}
            icon={<Icon icon={SkipForward} color="inherit" />}
          />
        </nav>
        <section className="story-phase-meter">
          <progress
            key={page}
            className="story-phase-progress"
            ref={phaseProgress}
            max={1}
            hidden
          />
          <section className="story-phase-checkpoints" aria-hidden="true">
            {(page === 'dataset'
              ? Object.values(datasetPhases)
                  .slice(1)
                  .map(([start]) => start)
              : page === 'cubics'
                ? cubicBeats.slice(1).map((_, index) => (index + 1) / cubicBeats.length)
                : []
            ).map((position) => (
              <i key={position} style={{ insetInlineStart: `${position * 100}%` }} />
            ))}
          </section>
        </section>
      </header>
      {cover ? (
        <section className="story-spread story-cover" aria-labelledby="chapter-title">
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
            </h1>
            <p className="story-lead">{chapter.introduction}</p>
          </header>
          <CoverTrajectories />
        </section>
      ) : (
        <section
          className={`story-spread${dataset ? ' story-paths' : cubicScene ? ' story-cubics' : ''}`}
          aria-labelledby="chapter-title"
        >
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
            </h1>
            <section className="story-prose" aria-label="Chapter prose" ref={prose}>
              <p className="story-lead">{cubicScene?.introduction ?? chapter.introduction}</p>
              {!nextBeat && <ChapterNotes id={page} />}
            </section>
          </header>
          <section className="story-evidence" aria-label={`${chapter.label} interactive figure`}>
            <FigureBoundary key={page}>
              <Suspense fallback={<p role="status">Loading interactive figure…</p>}>
                {dataset && (
                  <CorpusExplorer
                    key={playbackRun}
                    catalog={catalog}
                    catalogError={catalogError || clusterError}
                    clusters={clusters}
                    autoplay={autoplay}
                    startPhaseProgress={startPhaseProgress}
                  />
                )}
                {cubicScene && (
                  <PrimitiveExplorer
                    key={playbackRun}
                    scene={cubicScene}
                    beat={beat}
                    autoplay={autoplay}
                    onAdvance={autoplay && nextBeat ? advanceBeat : undefined}
                    startPhaseProgress={startPhaseProgress}
                  />
                )}
                {page === 'planning' && <RolloutDictionary />}
              </Suspense>
            </FigureBoundary>
          </section>
        </section>
      )}
    </article>
  );
}
