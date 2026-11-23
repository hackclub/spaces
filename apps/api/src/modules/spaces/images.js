import fs from 'fs';

const PLACEHOLDER = /\{\{(base64:)?([A-Za-z0-9_]+)\}\}/g;

export const renderImageFile = (templateUrl, { values = {}, files = {} } = {}) =>
  fs
    .readFileSync(templateUrl, 'utf8')
    .replace(/\n$/, '')
    .replace(PLACEHOLDER, (placeholder, encode, key) => {
      if (encode) {
        if (!files[key]) throw new Error(`${templateUrl} uses ${placeholder}, but no file was given for it`);
        return fs.readFileSync(files[key]).toString('base64');
      }
      if (values[key] === undefined)
        throw new Error(`${templateUrl} uses ${placeholder}, but no value was given for it`);
      return String(values[key]);
    });
