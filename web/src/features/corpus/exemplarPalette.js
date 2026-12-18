// Observable 10, by Jeff Pettiross (Apache-2.0).
// https://cmap-docs.readthedocs.io/en/latest/catalog/qualitative/observable:observable10/
const palette = [
  [66, 105, 208],
  [239, 177, 24],
  [255, 114, 92],
  [108, 197, 176],
  [60, 169, 81],
  [255, 138, 183],
  [164, 99, 242],
  [151, 187, 245],
  [156, 107, 78],
  [148, 152, 160],
  // Additional colors for the recorded path groups.
  [23, 112, 121],
  [159, 44, 99],
  [112, 127, 37],
  [203, 87, 30],
  [98, 62, 148],
  [47, 60, 75],
];

export function exemplarColors(groups) {
  return new Map(groups.map((group, index) => [String(group), palette[index % palette.length]]));
}
