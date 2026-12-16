export const VastError = {
  XML_PARSE: 100,
  NOT_LINEAR: 201,
  WRAPPER_GENERAL: 300,
  WRAPPER_TIMEOUT: 301,
  WRAPPER_LIMIT: 302,
  NO_ADS: 303,
  LINEAR_GENERAL: 400,
  MEDIA_NOT_FOUND: 401,
  MEDIA_TIMEOUT: 402,
  MEDIA_UNSUPPORTED: 403,
  MEDIA_DISPLAY: 405,
  UNDEFINED: 900,
  VPAID: 901,
};

export class AdError extends Error {
  constructor(code, message, afterImpression) {
    super(message);
    this.code = code;
    this.afterImpression = !!afterImpression;
  }
}
