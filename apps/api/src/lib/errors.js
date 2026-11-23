export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {{ code?: string | null, data?: any, cause?: unknown }} [options]
   */
  constructor(status, message, { code = null, data = null, cause } = {}) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.statusCode = status;
    this.code = code;
    this.data = data;
    this.expose = true;
  }
}

export class BadRequest extends HttpError {
  constructor(message = 'Bad request', options) {
    super(400, message, options);
  }
}

export class ValidationError extends BadRequest {}

export class Unauthorized extends HttpError {
  constructor(message = 'Unauthorized', options) {
    super(401, message, options);
  }
}

export class Forbidden extends HttpError {
  constructor(message = 'Forbidden', options) {
    super(403, message, options);
  }
}

export class NotFound extends HttpError {
  constructor(message = 'Not found', options) {
    super(404, message, options);
  }
}

export class Conflict extends HttpError {
  constructor(message = 'Conflict', options) {
    super(409, message, options);
  }
}

export class PayloadTooLarge extends HttpError {
  constructor(message = 'Too large', options) {
    super(413, message, options);
  }
}

export class TooManyRequests extends HttpError {
  constructor(message = 'Too many requests', options) {
    super(429, message, options);
  }
}

export class BadGateway extends HttpError {
  constructor(message = 'Bad gateway', options) {
    super(502, message, options);
  }
}

export class ServiceUnavailable extends HttpError {
  constructor(message = 'Service unavailable', options) {
    super(503, message, options);
  }
}
