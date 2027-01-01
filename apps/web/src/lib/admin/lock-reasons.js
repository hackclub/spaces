export const LOCK_REASONS = [
  {
    label: 'Crypto mining',
    text: "This space was using its machine for crypto mining, which isn't allowed on Spaces.",
  },
  {
    label: 'Lots of traffic',
    text: 'This space was sending a lot of traffic to other computers.',
  },
  {
    label: 'Hosting something not allowed',
    text: "This space was hosting something that isn't allowed on Spaces.",
  },
  {
    label: 'Still checking',
    text: "We're checking something in this space, and we'll unlock it when we're done.",
  },
];

/** @param {string} reason */
export const asOneLine = (reason) => reason.trim().replace(/\s*[\r\n]\s*/g, ' ');

/** @param {string} reason */
export const wroteTheirOwn = (reason) => {
  const written = asOneLine(reason);
  return written !== '' && !LOCK_REASONS.some(({ text }) => text === written);
};
