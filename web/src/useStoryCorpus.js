import { useEffect, useState } from 'react';
import { pathsUrl } from 'virtual:story-corpus';
import { loadPackedStoryPaths } from './packedStoryPaths.js';

export default function useStoryCorpus(page) {
  const [paths, setPaths] = useState(null);
  const [error, setError] = useState('');
  const needsPaths = page === 'dataset';

  useEffect(() => {
    if (!needsPaths || paths || error) return;
    if (!pathsUrl || typeof DecompressionStream === 'undefined') {
      setError('Recorded paths are unavailable in this browser.');
      return;
    }
    const controller = new AbortController();
    loadPackedStoryPaths(pathsUrl, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setPaths(loaded);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load the recorded paths.');
      });
    return () => controller.abort();
  }, [needsPaths, paths, error]);

  return {
    catalog: paths?.catalog,
    clusters: paths?.clusters,
    catalogError: error,
    clusterError: error,
  };
}
