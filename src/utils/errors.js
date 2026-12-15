class HttpError extends Error {
  constructor(statusCode, code, message) {
    super(message || code);
    this.statusCode = statusCode;
    this.code = code;
  }
}

const Errors = {
  tooLarge: () => new HttpError(413, "request_too_large"),
  unsupportedType: () => new HttpError(415, "invalid_content_type")
};

module.exports = { HttpError, Errors };
