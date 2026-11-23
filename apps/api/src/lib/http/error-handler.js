import crypto from 'crypto';
import { HttpError, NotFound } from '../errors.js';
import { config } from '../config.js';
import { logger, runWithRequestId } from '../logger.js';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

const isProduction = () => config.isProduction;

const errorStatus = (err) => {
  const status = Number(err?.statusCode);
  return Number.isInteger(status) && status >= 400 && status < 600 ? status : null;
};

function isExposed(err) {
  if (typeof err?.expose === 'boolean') return err.expose;
  const status = errorStatus(err);
  return status !== null && status < 500;
}

function publicErrorMessage(err, fallback = GENERIC_MESSAGE) {
  if (isExposed(err) || !isProduction()) return err?.message || fallback;
  return fallback;
}

function errorBody(err, id) {
  const message = publicErrorMessage(err);
  const known = err instanceof HttpError;
  return {
    ...(known && err.data ? err.data : {}),
    success: false,
    message,
    error: message,
    ...(known && err.code ? { code: err.code } : {}),
    requestId: id,
    ...(isProduction() ? {} : { stack: err?.stack }),
  };
}

function requestId(req, res, next) {
  req.id = crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  runWithRequestId(req.id, next);
}

function notFound(req, res, next) {
  next(new NotFound(`No route for ${req.method} ${req.originalUrl.split('?')[0]}`));
}

function errorHandler(err, req, res, next) {
  const id = req.id ?? crypto.randomUUID();
  const status = errorStatus(err) ?? (res.statusCode >= 400 ? res.statusCode : 500);

  if (!isExposed(err)) {
    logger.error('Request failed', {
      requestId: id,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status,
      err,
    });
  }

  if (res.headersSent) return next(err);

  res.set('X-Request-Id', id);
  res.status(status).json(errorBody(err, id));
}

export { requestId, notFound, errorHandler, isExposed, publicErrorMessage };
