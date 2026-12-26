/** @param {string} name */
export const suggestedUsername = (name) => {
  if (/^user[0-9a-f]{8}$/.test(name)) return '';
  const stem = name.replace(/[0-9a-f]{8}$/, '');
  return stem.length >= 3 ? stem : name;
};
