// Busboy emits partsLimit when the count reaches the limit, including
// the last valid file. Reject extra files/fields via their own limits.
export const uploadLimits = (files = 1) => ({
  fileSize: 10 * 1024 * 1024,
  fields: 0,
  files,
  parts: files + 1,
});
