// Phase boundaries in seconds, in the same order as the figure captions.
export const opening = {
  recording: 0,
  windows: 2,
  origin: 5,
  heading: 7,
  mirror: 9,
  cloud: 12,
  representatives: 14,
  end: 16,
};

const chapterSeconds = opening.end + 5;
const prepared = opening.cloud / chapterSeconds;
const organized = opening.end / chapterSeconds;
export const datasetPhases = {
  'Preparing windows': [0, prepared],
  'Selecting paths': [prepared, organized],
  'Playing paths': [organized, 1],
};
