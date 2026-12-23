// Reversed CMasher guppy (Ellert van der Velden, BSD-3-Clause), sampled from
// https://cmap-docs.readthedocs.io/en/stable/catalog/diverging/cmasher:guppy/
const colors =
  '1ECCBF 27C0C2 2AB4C5 28A9C8 259ECC 2293D1 2387D8 2C79E1 3A69EA 4A56F1 5941EF 622EE0 6422C9 631AAF 5F1396 5A0C7E 5E0F70 6B176D 791C6A 871F67 972062 A71E5C B81B55 C9154B D90A40 EA0131 F7131F FD3613 FE521B FE692B FC7E3D FA914F'
    .split(' ')
    .map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));

export function guppyColorChannels(value) {
  const position = Math.max(0, Math.min(1, value)) * (colors.length - 1);
  const index = Math.floor(position);
  const fraction = position - index;
  const next = colors[Math.min(index + 1, colors.length - 1)];
  return colors[index].map((channel, i) => channel + (next[i] - channel) * fraction);
}

export function guppyColor(value) {
  return `rgb(${guppyColorChannels(value).map(Math.round).join(', ')})`;
}
