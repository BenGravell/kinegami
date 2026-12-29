import { setPaused as setStoryPaused } from './story/storyClock.js';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Popover } from '@astryxdesign/core/Popover';
import { TopNav, TopNavItem } from '@astryxdesign/core/TopNav';
import { ArrowLeft, ArrowRight, Info, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import ActionRepresentationFigure from './features/story/ActionRepresentationFigure.jsx';
import TrajectoryFigure from './features/fit/TrajectoryFigure.jsx';
import CoverTrajectories from './features/story/CoverTrajectories.jsx';
import HighwayAbout from './features/planner/HighwayAbout.jsx';
import useStoryCorpus from './features/corpus/useStoryCorpus.js';
import { preloadStory } from './story/preloadStory.js';
import { actionBeats } from './features/story/actionBeats.js';
import { cubicBeats } from './features/story/cubicBeats.js';
import FitSceneIntro from './features/fit/FitSceneIntro.jsx';

const CorpusExplorer = lazy(() => import('./features/corpus/CorpusExplorer.jsx'));
const RolloutDictionary = lazy(() => import('./features/rollout/RolloutDictionary.jsx'));
const DictionaryCoverage = lazy(() => import('./features/rollout/DictionaryCoverage.jsx'));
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

const chapterBeats = {
  'car-drive': actionBeats.slice(0, 1),
  'action-representation': actionBeats.slice(1),
  cubics: cubicBeats,
  planning: [{ id: 'model' }, { id: 'coverage' }],
};

const dictionaryExplanations = [
  {
    title: 'Building the dictionary',
    text: 'K-means groups similar paths along the lane. Each of the 12 groups gives us a typical change in speed and a distance adjustment. That adjustment measures how far the car travels beyond or short of the distance predicted by constant acceleration.',
  },
  {
    title: 'Timing a lane change',
    text: 'We fit a timing parameter called skew to each recorded lane change. We keep the lower and upper quartiles for later and earlier moves, plus zero for a symmetric move. Combining these three timings with the 12 pairs gives 36 ways to change lanes.',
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
    id: 'action-representation',
    title: 'Representing a Trajectory',
  },
  {
    id: 'cubics',
    label: 'Position polynomials',
    title: 'Finding Lagom',
  },
  {
    id: 'planning',
    label: 'Motion planning',
    title: 'Writing a Dictionary',
    introduction:
      'Which five-second paths should the planner try? We learn a dictionary of skewed quintics from Argoverse 2 drives.',
  },
  {
    id: 'highway',
    label: 'Neighborhood planner',
    title: 'A Journey of a Thousand Miles',
    introduction:
      'Watch the planner navigate Stockholm traffic from Route 75 through Slakthusområdet to Hammarbyslussen. Jump to any leg to see how the planner handles it.',
  },
];

function readRoute() {
  const [route, beat] = window.location.hash.slice(1).split('/');
  const id =
    route === 'good-representation' ||
    (route === 'action-representation' &&
      ['actionSamples', 'maneuver', 'polynomials'].includes(beat))
      ? 'cubics'
      : route;
  const page = chapters.some((chapter) => chapter.id === id) ? id : chapters[0].id;
  return {
    page,
    beat: Math.max(0, chapterBeats[page]?.findIndex((scene) => scene.id === beat) ?? 0),
  };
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
  const scenes = chapterBeats[page];
  const coverage = page === 'planning' && scenes[beat].id === 'coverage';
  const fitScene = page === 'cubics' || page === 'action-representation' ? scenes[beat] : null;
  const nextBeat = scenes?.[beat + 1];
  const previousBeat = scenes?.[beat - 1];
  const lastPreviousBeat = chapterBeats[previous?.id]?.at(-1);
  const previousRoute = previousBeat
    ? `${page}/${previousBeat.id}`
    : lastPreviousBeat
      ? `${previous.id}/${lastPreviousBeat.id}`
      : previous?.id;
  const nextRoute = nextBeat ? `${page}/${nextBeat.id}` : next?.id;
  const dataset = page === 'dataset';
  const { catalog, representatives, catalogError } = useStoryCorpus(page);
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
    if (page === 'highway' || page === 'car-drive') {
      setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, [page]);

  function toggleStoryPlayback() {
    if (page === 'highway' || page === 'car-drive') {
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
    if (chapterBeats[page]) window.scrollTo(0, 0);
  }, [page, beat]);

  return (
    <article className="story">
      <header className="story-header">
        <TopNav
          className="story-contents"
          label="Story chapters"
          startContent={
            <section className="story-chapter-links">
              {chapters.map(({ id, title }) => (
                <TopNavItem key={id} label={title} href={`#${id}`} isSelected={id === page} />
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
            isDisabled={!['dataset', 'car-drive', 'highway'].includes(page)}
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
          className={`story-spread${dataset ? ' story-paths' : fitScene ? ' story-fit' : page === 'highway' ? ' story-road' : ''}`}
          aria-labelledby="chapter-title"
        >
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
              {page === 'highway' && (
                <Popover
                  label="About the planner"
                  isOpen={showHighwayAbout}
                  onOpenChange={setShowHighwayAbout}
                  width="36rem"
                  content={<HighwayAbout />}
                >
                  <Button
                    className="highway-info-button"
                    label="About the planner"
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    icon={<Info aria-hidden="true" />}
                  />
                </Popover>
              )}
            </h1>
            {fitScene ? (
              <FitSceneIntro
                scenes={scenes}
                activeId={fitScene.id}
                label="Trajectory representation"
                showTagline={page === 'cubics'}
                proseRef={prose}
              />
            ) : (
              page !== 'highway' && (
                <section className="story-prose" aria-label="Chapter prose" ref={prose}>
                  <p className="story-lead">
                    {coverage
                      ? 'How often does one candidate stay close to the recorded path for all five seconds?'
                      : chapter.introduction}
                  </p>
                  {coverage && (
                    <p className="story-lead">
                      We held out 90,230 driving windows. Each candidate starts at the recorded
                      speed. A match requires its position error to stay below the selected limit at
                      all 51 samples. We compare 12 paths for lane keeping and 36 for a lane change,
                      before applying vehicle limits.
                    </p>
                  )}
                  {page === 'planning' &&
                    !coverage &&
                    dictionaryExplanations.map(({ title, text }) => (
                      <div className="dictionary-explanation" key={title}>
                        <p className="dictionary-explanation-full">{text}</p>
                        <details className="dictionary-explanation-compact">
                          <summary>{title}</summary>
                          <div>
                            <p>{text}</p>
                          </div>
                        </details>
                      </div>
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
                {page === 'planning' && (coverage ? <DictionaryCoverage /> : <RolloutDictionary />)}
                {page === 'highway' && <HighwayPlanner key={playbackRun} running={playing} />}
              </Suspense>
            </FigureBoundary>
          </section>
        </section>
      )}
    </article>
  );
}
