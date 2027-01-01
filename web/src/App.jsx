import { setPaused as setStoryPaused } from './story/storyClock.js';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { TopNav, TopNavItem } from '@astryxdesign/core/TopNav';
import { ArrowLeft, ArrowRight, Info, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import ActionRepresentationFigure from './features/story/ActionRepresentationFigure.jsx';
import FrenetFigure from './features/story/FrenetFigure.jsx';
import TrajectoryFigure from './features/fit/TrajectoryFigure.jsx';
import CoverTrajectories from './features/story/CoverTrajectories.jsx';
import useStoryCorpus from './features/corpus/useStoryCorpus.js';
import { preloadStory } from './story/preloadStory.js';
import { trajectoryBeats } from './features/story/trajectoryBeats.js';
import FitSceneIntro from './features/fit/FitSceneIntro.jsx';

const CorpusExplorer = lazy(() => import('./features/corpus/CorpusExplorer.jsx'));
const RolloutDictionary = lazy(() => import('./features/rollout/RolloutDictionary.jsx'));
const HighwayPlanner = lazy(() => import('./features/planner/RoadPlanner.jsx'));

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

const frenetExplanations = [
  {
    title: 'Station',
    text: 'Start at 10 m/s. A holds that speed. Each letter pairs a speed change with a distance residual. For C, the car travels 1.39 m less in five seconds than it would under constant acceleration to the same final speed.',
  },
  {
    title: 'Lateral',
    text: 'A stays on the centerline. Each number pairs a final sideways offset with a skew. Positive skew moves the car across earlier. Negative skew delays the shift. Compare 1 and 2 as they reach the same offset.',
  },
  {
    title: 'Combine',
    text: 'Select a landmark or drag anywhere in either grid. A marks (0, 0) in both. The dots pair the two independent quintics at one-second intervals.',
  },
];

const dictionaryExplanations = [
  {
    title: 'Building the dictionary',
    text: 'Station measures distance along the road. K-means groups drives by station and speed over time. Each offset pairs a speed change with a distance residual relative to constant acceleration.',
  },
  {
    title: 'Lateral skews',
    text: 'We learn lateral skews separately from recorded lane changes. Positive skew advances the shift and negative skew delays it. Drag the scanline to see how each dictionary combines station offsets and skews for left turns.',
  },
  {
    title: 'Measuring coverage',
    text: 'We increase both counts and test each dictionary on the same 90,230 held-out windows. A match needs one path less than 2 m from the recorded position at all 51 samples, before applying vehicle limits.',
  },
];

const chapters = [
  {
    id: 'cover',
    label: 'Cover',
    title: 'Kinegami',
    introduction: 'Folding vehicle motion into a compact driving policy.',
  },
  {
    id: 'dataset',
    label: 'Dataset and paths',
    title: 'It All Begins with Data',
    introduction: (
      <>
        How do real vehicles move?
        <br />
        <a href="https://www.argoverse.org/av2.html">Argoverse 2 Motion Forecasting</a> data tells
        us.
      </>
    ),
  },
  {
    id: 'car-drive',
    title: 'What Makes a Car Drive?',
  },
  {
    id: 'trajectory',
    label: 'Trajectory representation',
    title: 'Representing a Trajectory',
    scenes: trajectoryBeats,
  },
  {
    id: 'frenet',
    label: 'Frenet coordinates',
    title: 'Adapting to the Road',
    introduction:
      'Imagine straightening the S-bend. Station s measures distance along the centerline. Lateral offset d measures distance perpendicular to it, positive to the left.',
    explanations: frenetExplanations,
  },
  {
    id: 'dictionary',
    explanations: dictionaryExplanations,
    label: 'Motion planning',
    title: 'Writing a Dictionary',
    introduction:
      'Which five-second paths should the planner try? We learn a dictionary of skewed quintics from Argoverse 2 drives.',
  },
  {
    id: 'journey',
    label: 'Neighborhood planner',
    title: 'A Journey of a Thousand Miles',
    introduction:
      'Watch the planner navigate Stockholm traffic from Route 75 through Slakthusområdet to Hammarbyslussen. Jump to any leg to see how the planner handles it.',
  },
];

function readRoute() {
  const [id, sceneId] = window.location.hash.slice(1).split('/');
  const chapter = chapters.find((chapter) => chapter.id === id) ?? chapters[0];
  return {
    page: chapter.id,
    beat: Math.max(0, chapter.scenes?.findIndex((scene) => scene.id === sceneId) ?? 0),
  };
}

function chapterRoute(chapter, scene = chapter?.scenes?.[0]) {
  if (scene?.id) return `${chapter.id}/${scene.id}`;
  return chapter?.id;
}

export default function App() {
  const [{ page, beat, autoplay }, setRoute] = useState(readRoute);
  useEffect(() => {
    void preloadStory();
  }, []);
  const heading = useRef(null);
  const prose = useRef(null);
  const [playbackComplete, setPlaybackComplete] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [showHighwayAbout, setShowHighwayAbout] = useState(false);
  const [playbackRun, setPlaybackRun] = useState(0);
  const index = chapters.findIndex(({ id }) => id === page);
  const chapter = chapters[index];
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const cover = page === 'cover';
  const scenes = chapter.scenes;
  const fitScene = page === 'trajectory' ? scenes[beat] : null;
  const previousRoute =
    beat > 0
      ? chapterRoute(chapter, scenes[beat - 1])
      : chapterRoute(previous, previous?.scenes?.at(-1));
  const nextRoute = scenes?.[beat + 1]
    ? chapterRoute(chapter, scenes[beat + 1])
    : chapterRoute(next);
  const dataset = page === 'dataset';
  const { catalog, representatives, catalogError } = useStoryCorpus(page);
  useEffect(() => {
    function navigate() {
      setShowHighwayAbout(false);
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
    const autoplay = nextRoute === 'dataset';
    const play = autoplay && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPlaybackComplete(!play);
    setStoryPaused(false);
    setPlaying(play);
    window.history.pushState(null, '', `#${nextRoute}`);
    setRoute({ ...readRoute(), autoplay });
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

  const finishPlayback = useCallback(() => {
    setPlaying(false);
    setPlaybackComplete(true);
  }, []);

  useEffect(() => {
    if (page === 'journey' || page === 'car-drive') {
      setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, [page]);

  function toggleStoryPlayback() {
    if (page === 'journey' || page === 'car-drive') {
      setPlaying((current) => !current);
      return;
    }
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
    if (scenes) window.scrollTo(0, 0);
  }, [page, beat, scenes]);

  return (
    <article className="story">
      <header className="story-header">
        <TopNav
          className="story-contents"
          label="Story chapters"
          startContent={
            <section className="story-chapter-links">
              {chapters.map((item) => (
                <TopNavItem
                  key={item.id}
                  label={item.title}
                  href={`#${chapterRoute(item)}`}
                  isSelected={item.id === page}
                />
              ))}
            </section>
          }
        />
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
            isDisabled={!['dataset', 'car-drive', 'journey'].includes(page)}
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
            href={nextRoute ? `#${chapterRoute(chapters.at(-1))}` : undefined}
            isDisabled={!nextRoute}
            icon={<Icon icon={SkipForward} color="inherit" />}
          />
        </nav>
      </header>
      {cover ? (
        <section className="story-spread story-cover" aria-labelledby="chapter-title">
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
            </h1>
            <p className="story-lead">{chapter.introduction}</p>
          </header>
          <CoverTrajectories key={playbackRun} />
        </section>
      ) : page === 'car-drive' ? (
        <section
          className="story-spread story-action-representation action-scene-actions"
          aria-labelledby="chapter-title"
        >
          <ActionRepresentationFigure playing={playing}>
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
            </h1>
          </ActionRepresentationFigure>
        </section>
      ) : (
        <section
          className={`story-spread${dataset ? ' story-paths' : fitScene ? ' story-fit' : page === 'journey' ? ' story-road' : page === 'dictionary' ? ' story-dictionary' : page === 'frenet' ? ' story-frenet' : ''}`}
          aria-labelledby="chapter-title"
        >
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
              {page === 'journey' && (
                <Button
                  className="highway-info-button"
                  label="About the planner"
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  aria-haspopup="dialog"
                  onClick={() => setShowHighwayAbout(true)}
                  icon={<Info aria-hidden="true" />}
                />
              )}
            </h1>
            {fitScene ? (
              <FitSceneIntro
                scenes={scenes}
                activeId={fitScene.id}
                label="Trajectory representation"
                proseRef={prose}
              />
            ) : (
              page !== 'journey' && (
                <section className="story-prose" aria-label="Chapter prose" ref={prose}>
                  <p className="story-lead">{chapter.introduction}</p>
                  {page === 'frenet' && (
                    <details className="frenet-guide" name="frenet">
                      <summary>Grid</summary>
                      <section>
                        <p>{chapter.introduction}</p>
                      </section>
                    </details>
                  )}
                  {chapter.explanations?.map(({ title, text }) => (
                    <section className="dictionary-explanation" key={title}>
                      <p className="dictionary-explanation-full">{text}</p>
                      <details
                        className="dictionary-explanation-compact"
                        name={page === 'frenet' ? 'frenet' : undefined}
                      >
                        <summary>{title}</summary>
                        <section>
                          <p>{text}</p>
                        </section>
                      </details>
                    </section>
                  ))}
                </section>
              )
            )}
          </header>
          <section className="story-evidence" aria-label={`${chapter.label} interactive figure`}>
            <FigureBoundary key={page}>
              <Suspense fallback={<p role="status">Loading interactive figure…</p>}>
                {dataset && (
                  <CorpusExplorer
                    key={playbackRun}
                    catalog={catalog}
                    catalogError={catalogError}
                    representatives={representatives}
                    autoplay={autoplay}
                    onFinish={finishPlayback}
                  />
                )}
                {fitScene && <TrajectoryFigure scene={fitScene} />}
                {page === 'frenet' && <FrenetFigure />}
                {page === 'dictionary' && <RolloutDictionary />}
                {page === 'journey' && (
                  <HighwayPlanner
                    key={playbackRun}
                    running={playing && !showHighwayAbout}
                    guideTitle={showHighwayAbout ? chapter.title : null}
                    onCloseGuide={() => setShowHighwayAbout(false)}
                  />
                )}
              </Suspense>
            </FigureBoundary>
          </section>
        </section>
      )}
    </article>
  );
}
