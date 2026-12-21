// Phase boundaries in seconds, in the same order as the figure captions.
export const opening = {
  recording: 0,
  windows: 2,
  origin: 5,
  heading: 7,
  mirror: 9,
  cloud: 12,
  groups: 14,
  representatives: 16,
  end: 18,
};

const chapterSeconds = opening.end + 5;
const prepared = opening.cloud / chapterSeconds;
const organized = opening.end / chapterSeconds;
export const datasetPhases = {
  'Preparing windows': [0, prepared],
  'Organizing paths': [prepared, organized],
  'Playing paths': [organized, 1],
};
