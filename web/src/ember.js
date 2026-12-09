// CMasher ember, sampled at the 32 stops published by the cmap catalog.
const colors = [
  '000000',
  '020204',
  '08070f',
  '130c1a',
  '1f1124',
  '2b152d',
  '381734',
  '45193a',
  '531a3f',
  '601a42',
  '6e1945',
  '7c1746',
  '8b1445',
  '990f43',
  'a70b3e',
  'b40a38',
  'bf1231',
  'c91f29',
  'd22d21',
  'd93c1a',
  'de4a13',
  'e3580c',
  'e86505',
  'eb7302',
  'ee8101',
  'f18e04',
  'f29b0c',
  'f3a915',
  'f4b71f',
  'f3c429',
  'f2d233',
  'f1e13e',
].map((hex) => [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16)));

export function emberColor(value) {
  const position = Math.max(0, Math.min(1, value)) * (colors.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = colors[Math.min(index + 1, colors.length - 1)];
  const rgb = colors[index].map((channel, i) =>
    Math.round(channel + (next[i] - channel) * fraction),
  );
  return `rgb(${rgb.join(', ')})`;
}
