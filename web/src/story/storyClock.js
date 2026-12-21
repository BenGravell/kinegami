// A shared clock keeps chapter animations and their progress meter in sync.
let pausedAt = null;
let offset = 0;
const pending = new Map();
let nextId = 0;

export function now() {
  return (pausedAt ?? performance.now()) - offset;
}

export function requestFrame(callback) {
  const id = ++nextId;
  function tick(timestamp) {
    if (pausedAt !== null) return;
    pending.delete(id);
    // The second time is shared by all callbacks for the same display frame.
    callback(now(), timestamp - offset);
  }
  pending.set(id, {
    callback: tick,
    request: pausedAt === null ? requestAnimationFrame(tick) : null,
  });
  return id;
}

export function cancelFrame(id) {
  const entry = pending.get(id);
  if (!entry) return;
  if (entry.request !== null) cancelAnimationFrame(entry.request);
  pending.delete(id);
}

export function setPaused(paused) {
  if (paused && pausedAt === null) {
    pausedAt = performance.now();
    for (const entry of pending.values()) {
      if (entry.request !== null) cancelAnimationFrame(entry.request);
      entry.request = null;
    }
  } else if (!paused && pausedAt !== null) {
    offset += performance.now() - pausedAt;
    pausedAt = null;
    for (const entry of pending.values()) entry.request = requestAnimationFrame(entry.callback);
  }
  document.querySelectorAll('.corpus-opening *').forEach((element) => {
    for (const animation of element.getAnimations()) {
      if (paused) animation.pause();
      else animation.play();
    }
  });
}

export function isPaused() {
  return pausedAt !== null;
}
