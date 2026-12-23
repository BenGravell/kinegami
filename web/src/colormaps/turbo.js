// Turbo colormap, sampled at evenly spaced positions from Matplotlib's Turbo palette.
const colors = [
  '30123b',
  '392a73',
  '4040a2',
  '4456c7',
  '466be3',
  '4680f6',
  '4294ff',
  '37a8fa',
  '28bceb',
  '1ccdd8',
  '18ddc2',
  '1fe9af',
  '32f298',
  '4ef97d',
  '6dfe62',
  '8bff4b',
  'a4fc3c',
  'b9f635',
  'cdec34',
  'dfdf37',
  'eecf3a',
  'f8be39',
  'fdac34',
  'fe962b',
  'fb7e21',
  'f46617',
  'eb500e',
  'df3f08',
  'd02f05',
  'be2102',
  'a91601',
  '920b01',
  '7a0403',
].map((hex) => [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16)));

export function turboColor(value) {
  const position = Math.max(0, Math.min(1, value)) * (colors.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = colors[Math.min(index + 1, colors.length - 1)];
  const rgb = colors[index].map((channel, i) =>
    Math.round(channel + (next[i] - channel) * fraction),
  );
  return `rgb(${rgb.join(', ')})`;
}
