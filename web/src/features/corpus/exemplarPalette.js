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
  // Additional colors for the recorded paths.
  [23, 112, 121],
  [159, 44, 99],
  [112, 127, 37],
  [203, 87, 30],
  [98, 62, 148],
  [47, 60, 75],
  [16, 136, 173],
  [191, 76, 43],
  [122, 79, 10],
  [76, 70, 181],
  [0, 142, 106],
  [193, 57, 123],
  [118, 144, 49],
  [120, 75, 120],
  [37, 115, 73],
  [185, 115, 28],
  [89, 143, 225],
  [214, 75, 85],
  [30, 79, 131],
  [165, 83, 188],
  [65, 138, 146],
  [136, 53, 46],
];

export function exemplarColors(groups) {
  return new Map(groups.map((group, index) => [String(group), palette[index % palette.length]]));
}
