import report from '../../../data/models/trajectory-errors.json' with { type: 'json' };

export const windowCount = report.windows.toLocaleString('en-US');
export const payloadRows = report.rows.map((row) => {
  const pairs = row.bytes / 8;
  return { ...row, positionsCount: pairs + 1, xyDegree: pairs + 1, actionDegree: pairs - 1 };
});

export const defaultErrors = payloadRows.find((row) => row.bytes === 32);
export const distributions = report.histogram32;
export const jerkDistributions = report.jerk_histogram32;

export function actionError(terms) {
  return payloadRows.find((row) => row.bytes === terms * 4).polynomial;
}
