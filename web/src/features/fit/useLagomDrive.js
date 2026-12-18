import { useEffect, useState } from 'react';
import { loadStoryJson } from '../../story/preloadStory.js';
import reportUrl from '../../../../data/models/action-primitives.json?url';

export default function useLagomDrive() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    loadStoryJson(reportUrl)
      .then((data) => {
        const drive = data.examples.find((example) => example.id === 52175);
        if (!drive) {
          throw new Error('Could not load drive 52175.');
        }
        if (!controller.signal.aborted)
          setReport({
            drive,
            bank: data.banks[data.candidates[data.selected_index].family],
            frames: data.frames,
            sample_rate: data.sample_rate,
          });
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  return { report, error };
}
