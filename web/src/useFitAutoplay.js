import { useEffect } from 'react';

export default function useFitAutoplay(sceneId, autoplay, onAdvance, startPhaseProgress, label) {
  useEffect(() => {
    if (!autoplay) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;
    const stop = startPhaseProgress(label, 5500, undefined, (progress) => {
      if (progress === 1) onAdvance?.();
    });
    motion.addEventListener('change', stop);
    return () => {
      motion.removeEventListener('change', stop);
      stop();
    };
  }, [sceneId, autoplay, onAdvance, startPhaseProgress, label]);
}
