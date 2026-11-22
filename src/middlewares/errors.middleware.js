import crypto from 'crypto';

const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

const isProduction = () => process.env.NODE_ENV === 'production';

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

function requestId(req, res, next) {
  req.id = crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

function notFound(req, res, next) {
  const error = new Error(`🔍 - Not Found - ${req.originalUrl}`);
  error.statusCode = 404;
  error.expose = true;
  next(error);
}

function errorHandler(err, req, res, next) {
  const id = req.id ?? crypto.randomUUID();
  const status = errorStatus(err) ?? (res.statusCode >= 400 ? res.statusCode : 500);

  if (!isExposed(err)) {
    console.error(`Request ${id} failed (${req.method} ${req.originalUrl.split('?')[0]}):`, err);
  }

  if (res.headersSent) return next(err);

  res.set('X-Request-Id', id);
  res.status(status).json({
    success: false,
    message: publicErrorMessage(err),
    requestId: id,
    ...(isProduction() ? {} : { stack: err?.stack }),
  });
}

export {
  requestId,
  notFound,
  errorHandler,
  isExposed,
  publicErrorMessage,
};
