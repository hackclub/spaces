import { ValidationError } from '../errors.js';
import { id } from '../schemas.js';

const PARTS = ['params', 'query', 'body'];

const firstIssue = (error) => {
  const [issue] = error.issues;
  return { message: issue.message, field: issue.path.join('.') || null };
};

export const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const { message, field } = firstIssue(result.error);
    throw new ValidationError(message, { code: 'invalid_input', data: field ? { field } : null });
  }
  return result.data;
};

export const validate = (schemas) => (req, res, next) => {
  for (const part of PARTS) {
    if (!schemas[part]) continue;
    const value = parse(schemas[part], req[part] ?? {});
    Object.defineProperty(req, part, { value, writable: true, configurable: true, enumerable: true });
  }
  next();
};

export const idParam = (message) => {
  const schema = id(message);
  return (req, res, next, value, name) => {
    try {
      req.params[name] = parse(schema, value);
      next();
    } catch (error) {
      next(error);
    }
  };
};

export const validateInput = (schema) => (req, res, next) => {
  req.input = parse(schema, req.method === 'GET' || req.method === 'HEAD' ? req.query : req.body);
  next();
};
