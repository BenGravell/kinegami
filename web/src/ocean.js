// CMasher ocean, sampled every 12 entries from 0 to 0.8 of its 256-color map.
const colors = [
  '1c0041',
  '21114e',
  '251f5b',
  '262c67',
  '273972',
  '26467b',
  '255383',
  '255f8a',
  '276b8f',
  '2b7794',
  '328399',
  '3b8f9e',
  '469ba2',
  '54a7a6',
  '64b2aa',
  '79bdaf',
  '90c7b6',
  'a7d0c1',
].map((hex) => [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16)));

export function oceanColor(value) {
  const position = Math.max(0, Math.min(1, value)) * (colors.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = colors[Math.min(index + 1, colors.length - 1)];
  const rgb = colors[index].map((channel, i) =>
    Math.round(channel + (next[i] - channel) * fraction),
  );
  return `rgb(${rgb.join(', ')})`;
}
