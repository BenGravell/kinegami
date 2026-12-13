// Split the viewer's source bank into portable data and optional fit diagnostics.
export function actionBundleFiles(bank) {
  const {
    coefficients_by_size: dictionaries,
    version,
    levels,
    recommended_size,
    frames,
    sample_rate_hz,
    coefficient_order,
    selected_model,
    speed_model,
    decoder,
    ...metadata
  } = bank;
  const schema = {
    version,
    levels,
    recommended_size,
    frames,
    sample_rate_hz,
    coefficient_order,
    selected_model,
    speed_model,
    decoder,
  };
  return {
    'schema.json': JSON.stringify(schema),
    'metadata.json': JSON.stringify(metadata),
    ...Object.fromEntries(
      Object.entries(dictionaries).map(([size, rows]) => [
        `dictionary-${size}.json`,
        JSON.stringify(rows),
      ]),
    ),
  };
}
