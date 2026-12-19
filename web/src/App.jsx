import {
  now as storyNow,
  requestFrame as storyRequestFrame,
  cancelFrame as storyCancelFrame,
  setPaused as setStoryPaused,
} from './story/storyClock.js';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { TopNav, TopNavItem } from '@astryxdesign/core/TopNav';
import {
  ArrowLeft,
  ArrowRight,
  Info,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  Component,
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import ActionRepresentationFigure from './features/story/ActionRepresentationFigure.jsx';
import SamplingFigure from './features/story/SamplingFigure.jsx';
import TrajectoryFigure from './features/fit/TrajectoryFigure.jsx';
import CoverTrajectories from './features/story/CoverTrajectories.jsx';
import HighwayAbout from './features/planner/HighwayAbout.jsx';
import useStoryCorpus from './features/corpus/useStoryCorpus.js';
import { preloadStory } from './story/preloadStory.js';
import { actionBeats } from './features/story/actionBeats.js';
import { cubicBeats } from './features/story/cubicBeats.js';
import FitSceneIntro from './features/fit/FitSceneIntro.jsx';

const CorpusExplorer = lazy(() => import('./features/corpus/CorpusExplorer.jsx'));
const PrimitiveExplorer = lazy(() => import('./features/fit/PrimitiveExplorer.jsx'));
const RolloutDictionary = lazy(() => import('./features/rollout/RolloutDictionary.jsx'));
const HighwayPlanner = lazy(() => import('./features/planner/RoadPlanner.jsx'));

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

const chapterBeats = {
  'car-drive': actionBeats.slice(0, 1),
  'action-representation': actionBeats.slice(1),
  cubics: cubicBeats,
};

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
        How do real vehicles move?{' '}
        <a href="https://www.argoverse.org/av2.html">Argoverse 2 Motion Forecasting</a> data tells
        us.
        <br />
        From 80,000+ recorded trajectories, we take five-second windows starting one second apart.
        We align each path to a shared origin and heading, mirror paths that end on the right, and
        group similar shapes. The bold paths represent each group. The gray hull encloses all the
        window paths.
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
    label: 'Action polynomials',
    title: 'Finding Lagom',
  },
  {
    id: 'planning',
    label: 'Motion planning',
    title: 'Writing a Dictionary',
    introduction: (
      <>
        In downstream applications, like sampling-based motion planning, we need a compact, finite
        description of the possible trajectories the vehicle should take.
        <br />
        <br />
        For that, we use k-means to learn representatives that provide high coverage of the dataset.
        Each dictionary size gets its own independent fit.
      </>
    ),
  },
  {
    id: 'highway',
    label: 'Neighborhood planner',
    title: 'The Little Planner Engine That Could',
    introduction:
      'Watch the planner pass slower traffic on three-lane I-80, brake for cross traffic in Davis and return to the freeway. Jump to any leg to see how the planner handles it.',
  },
];

function ModelComponents({ title, components }) {
  return (
    <Card className="car-model-card" padding={1.5}>
      <Text as="h3" type="label" weight="bold">
        {title}
      </Text>
      <dl className="car-model-components">
        {components.map(([variable, meaning]) => (
          <Fragment key={variable}>
            <dt>
              <var>{variable}</var>
            </dt>
            <dd>{meaning}</dd>
          </Fragment>
        ))}
      </dl>
    </Card>
  );
}

function CarModel() {
  return (
    <section className="car-model">
      <p>
        What if we recorded what the driver did? Here we apply random piecewise-linear-in-time
        acceleration and curvature actions. The kinematics turn those actions into a trajectory.
      </p>
      <Grid columns={2} gap={2}>
        <Grid columns={1} gap={2}>
          <ModelComponents
            title="State"
            components={[
              ['x', 'x-position'],
              ['y', 'y-position'],
              ['θ', 'Heading'],
              ['v', 'Signed velocity'],
            ]}
          />
          <ModelComponents
            title="Action"
            components={[
              ['a', 'Acceleration'],
              ['κ', 'Curvature'],
            ]}
          />
        </Grid>
        <Card className="car-model-card car-equations" variant="muted" padding={1.5}>
          <Text as="h3" type="label" weight="bold">
            Kinematics
          </Text>
          <math
            display="block"
            aria-label="x dot equals velocity times cosine of heading. y dot equals velocity times sine of heading. Heading rate equals velocity times curvature. Velocity rate equals acceleration."
          >
            <mtable columnalign="right center left" columnspacing="0.5em">
              <mtr>
                <mtd>
                  <mover>
                    <mi>x</mi>
                    <mo>˙</mo>
                  </mover>
                </mtd>
                <mtd>
                  <mo>=</mo>
                </mtd>
                <mtd>
                  <mi>v</mi>
                  <mspace width="thinmathspace" />
                  <mi mathvariant="normal">cos</mi>
                  <mo>⁡</mo>
                  <mi>θ</mi>
                </mtd>
              </mtr>
              <mtr>
                <mtd>
                  <mover>
                    <mi>y</mi>
                    <mo>˙</mo>
                  </mover>
                </mtd>
                <mtd>
                  <mo>=</mo>
                </mtd>
                <mtd>
                  <mi>v</mi>
                  <mspace width="thinmathspace" />
                  <mi mathvariant="normal">sin</mi>
                  <mo>⁡</mo>
                  <mi>θ</mi>
                </mtd>
              </mtr>
              <mtr>
                <mtd>
                  <mover>
                    <mi>θ</mi>
                    <mo>˙</mo>
                  </mover>
                </mtd>
                <mtd>
                  <mo>=</mo>
                </mtd>
                <mtd>
                  <mi>v</mi>
                  <mi>κ</mi>
                </mtd>
              </mtr>
              <mtr>
                <mtd>
                  <mover>
                    <mi>v</mi>
                    <mo>˙</mo>
                  </mover>
                </mtd>
                <mtd>
                  <mo>=</mo>
                </mtd>
                <mtd>
                  <mi>a</mi>
                </mtd>
              </mtr>
            </mtable>
          </math>
        </Card>
      </Grid>
    </section>
  );
}

function readRoute() {
  const [route, beat] = window.location.hash.slice(1).split('/');
  const id = route;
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
  const phaseProgress = useRef(null);
  const stopActiveProgress = useRef(null);
  const [playbackComplete, setPlaybackComplete] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [showHighwayAbout, setShowHighwayAbout] = useState(false);
  const [playbackRun, setPlaybackRun] = useState(0);
  const index = chapters.findIndex(({ id }) => id === page);
  const chapter = chapters[index];
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const cover = page === 'cover';
  const actionRepresentation = page === 'car-drive' || page === 'action-representation';
  const cubicScene = page === 'cubics' ? cubicBeats[beat] : null;
  const scenes = chapterBeats[page];
  const ActionFigure = {
    actions: ActionRepresentationFigure,
    representations: TrajectoryFigure,
    xyPolynomial: TrajectoryFigure,
    actionSamples: TrajectoryFigure,
    maneuver: TrajectoryFigure,
    polynomials: SamplingFigure,
  }[scenes?.[beat]?.id];
  const nextBeat = scenes?.[beat + 1];
  const previousBeat = scenes?.[beat - 1];
  const lastPreviousBeat = chapterBeats[previous?.id]?.at(-1);
  const previousRoute = previousBeat
    ? `${page}/${previousBeat.id}`
    : lastPreviousBeat
      ? `${previous.id}/${lastPreviousBeat.id}`
      : previous?.id;
  const nextRoute = nextBeat ? `${page}/${nextBeat.id}` : next?.id;
  const advanceBeat = useCallback(() => {
    const current = readRoute();
    if ((!nextBeat && page !== 'car-drive') || current.page !== page || current.beat !== beat)
      return;
    window.history.replaceState(
      window.history.state,
      '',
      `#${nextBeat ? `${page}/${nextBeat.id}` : 'action-representation'}`,
    );
    setRoute({ ...readRoute(), autoplay: true });
  }, [page, beat, nextBeat]);
  function exploreAction() {
    phaseProgress.current.hidden = true;
    setStoryPaused(false);
    setPlaying(false);
    setPlaybackComplete(true);
    setRoute((route) => ({ ...route, autoplay: false }));
  }
  const dataset = page === 'dataset';
  const { catalog, clusters, catalogError, clusterError } = useStoryCorpus(page);
  const startPhaseProgress = useCallback(
    (label, duration, start = storyNow(), onProgress) => {
      if (!autoplay) return () => {};
      const phases =
        page === 'dataset'
          ? datasetPhases
          : scenes && (label === 'Comparing action models' || label === 'Representing motion')
            ? { [label]: [beat / scenes.length, (beat + 1) / scenes.length] }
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
        onProgress?.(fraction);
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
    [autoplay, beat, page, scenes],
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
      !['dataset', 'car-drive', 'action-representation', 'cubics'].includes(
        nextRoute.split('/')[0],
      ) ||
        nextRoute === 'cubics/just-right' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    setStoryPaused(false);
    setPlaying(
      ['dataset', 'car-drive', 'action-representation', 'cubics'].includes(
        nextRoute.split('/')[0],
      ) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
    window.history.pushState(null, '', `#${nextRoute}`);
    setRoute({
      ...readRoute(),
      autoplay:
        !['car-drive', 'action-representation'].includes(nextRoute.split('/')[0]) ||
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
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

  useEffect(() => {
    if (page === 'highway') {
      setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  }, [page]);

  function restartChapter() {
    setStoryPaused(false);
    setPlaybackRun((run) => run + 1);
    const animated = [
      'dataset',
      'car-drive',
      'action-representation',
      'cubics',
      'highway',
    ].includes(page);
    setPlaybackComplete(!animated);
    setPlaying(animated);
    if (scenes) {
      window.history.replaceState(window.history.state, '', `#${page}`);
      setRoute({ ...readRoute(), autoplay: true });
    } else {
      setRoute((route) => ({ ...route, autoplay: true }));
    }
  }

  function toggleStoryPlayback() {
    if (page === 'highway') {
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
            isDisabled={
              !['dataset', 'car-drive', 'action-representation', 'cubics', 'highway'].includes(page)
            }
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
          <Button
            label="Restart chapter"
            isIconOnly
            variant="primary"
            size="lg"
            onClick={restartChapter}
            icon={<Icon icon={RotateCcw} color="inherit" />}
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
              : scenes
                ? scenes.slice(1).map((_, index) => (index + 1) / scenes.length)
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
          <CoverTrajectories key={playbackRun} />
        </section>
      ) : actionRepresentation ? (
        <section
          className={`story-spread story-action-representation action-scene-${scenes[beat].id}${scenes[beat].model ? ' story-fit' : ''}`}
          aria-labelledby="chapter-title"
        >
          <header className="story-intro">
            <h1 id="chapter-title" tabIndex={-1} ref={heading}>
              {chapter.title}
            </h1>
            {scenes[beat].model ? (
              <FitSceneIntro
                scenes={scenes.filter((scene) => scene.model)}
                activeId={scenes[beat].id}
                label="Trajectory representation"
              />
            ) : (
              <section
                className="story-prose action-representation-prose"
                aria-label="Chapter prose"
              >
                {scenes.map((scene, index) => (
                  <section key={scene.id} aria-hidden={index !== beat}>
                    {scene.title !== chapter.title && <h2>{scene.title}</h2>}
                    {scene.id === 'actions' ? <CarModel /> : <p>{scene.introduction}</p>}
                  </section>
                ))}
              </section>
            )}
          </header>
          <section
            className="story-evidence"
            aria-label="Trajectory representation interactive figure"
          >
            <ActionFigure
              key={playbackRun}
              scene={scenes[beat]}
              autoplay={autoplay}
              onAdvance={advanceBeat}
              onExplore={exploreAction}
              startPhaseProgress={startPhaseProgress}
            />
          </section>
        </section>
      ) : (
        <section
          className={`story-spread${dataset ? ' story-paths' : cubicScene ? ' story-cubics story-fit' : page === 'highway' ? ' story-road' : ''}`}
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
                    icon={<Info size={20} aria-hidden="true" />}
                  />
                </Popover>
              )}
            </h1>
            {cubicScene ? (
              <FitSceneIntro
                scenes={cubicBeats}
                activeId={cubicScene.id}
                label="Action model"
                proseRef={prose}
              />
            ) : (
              page !== 'highway' && (
                <section className="story-prose" aria-label="Chapter prose" ref={prose}>
                  <p className="story-lead">{chapter.introduction}</p>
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
                {page === 'planning' && <RolloutDictionary key={playbackRun} />}
                {page === 'highway' && <HighwayPlanner key={playbackRun} running={playing} />}
              </Suspense>
            </FigureBoundary>
          </section>
        </section>
      )}
    </article>
  );
}
