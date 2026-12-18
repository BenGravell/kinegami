import { pathsUrl } from 'virtual:story-corpus';
import reportUrl from '../../../data/models/action-primitives.json?url';
import continuousUrl from '../../../data/models/continuous-speed-bank.json?url';
import rasterUrl from '../assets/story-raster.png';
import { loadPackedStoryPaths } from '../features/corpus/packedStoryPaths.js';
const jsonLoads = new Map();
let pathsLoad;
export function loadStoryJson(url) {
  if (!jsonLoads.has(url)) {
    const request = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
      return response.json();
    });
    jsonLoads.set(url, request);
    request.catch(() => jsonLoads.delete(url));
  }
  return jsonLoads.get(url);
}
export function loadStoryPaths() {
  if (!pathsLoad) {
    if (!pathsUrl || typeof DecompressionStream === 'undefined')
      return Promise.reject(new Error('Recorded paths are unavailable in this browser.'));
    pathsLoad = loadPackedStoryPaths(pathsUrl, new AbortController().signal);
    pathsLoad.catch(() => {
      pathsLoad = undefined;
    });
  }
  return pathsLoad;
}
export async function preloadStory() {
  const steps = [
    () => loadStoryPaths(),
    () => import('../features/corpus/CorpusExplorer.jsx'),
    () => import('../features/corpus/CorpusOpening.jsx'),
    () =>
      new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = resolve;
        image.onerror = reject;
        image.src = rasterUrl;
      }),
    () => import('../features/corpus/TrajectoryDive.jsx'),
    () => import('../features/fit/PrimitiveExplorer.jsx'),
    () => loadStoryJson(reportUrl),
    () => import('../features/rollout/RolloutDictionary.jsx'),
    () => loadStoryJson(continuousUrl),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch {
      /* The chapter can retry when opened. */
    }
  }
}
