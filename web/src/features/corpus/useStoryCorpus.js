import { useEffect, useState } from 'react';
import { loadStoryPaths } from '../../story/preloadStory.js';

export default function useStoryCorpus(page) {
  const [paths, setPaths] = useState(null);
  const [error, setError] = useState('');
  const needsPaths = page === 'dataset';

  useEffect(() => {
    if (!needsPaths || paths || error) return;
    let active = true;
    loadStoryPaths()
      .then((loaded) => {
        if (active) setPaths(loaded);
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [needsPaths, paths, error]);

  return {
    catalog: paths?.catalog,
    clusters: paths?.clusters,
    catalogError: error,
    clusterError: error,
  };
}
