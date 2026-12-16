const twoDigits = (value) => String(value).padStart(2, '0');

export function playheadClock(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  const millis = Math.round(((seconds || 0) - whole) * 1000);
  return (
    twoDigits(Math.floor(whole / 3600)) + ':' +
    twoDigits(Math.floor((whole % 3600) / 60)) + ':' +
    twoDigits(whole % 60) + '.' + String(Math.max(0, millis)).padStart(3, '0')
  );
}

export function cacheBuster() {
  return String(Math.floor(10000000 + Math.random() * 89999999));
}

/** Replaces [MACRO] and %5BMACRO%5D with url-encoded values; unknown macros stay untouched. */
export function expandMacros(url, values) {
  const known = Object.assign({ CACHEBUSTING: cacheBuster(), TIMESTAMP: new Date().toISOString() }, values);
  return url.replace(/\[([A-Za-z_]+)\]|%5B([A-Za-z_]+)%5D/g, (match, plain, encoded) => {
    const name = (plain || encoded).toUpperCase();
    return known[name] === undefined || known[name] === null ? match : encodeURIComponent(known[name]);
  });
}

const EMPTY_PARAMETER_VALUES = {
  AV_URL: (page) => page.url,
  AV_WIDTH: (page) => page.width,
  AV_HEIGHT: (page) => page.height,
  AV_GDPR: (page) => page.gdpr,
  AV_CONSENT: (page) => page.consent,
  AV_CCPA: (page) => page.usPrivacy,
  cb: () => cacheBuster(),
  correlator: () => cacheBuster() + cacheBuster(),
  description_url: (page) => page.url,
};

/** Ad servers bid lower or not at all on requests that arrive with their page and size parameters left empty. */
export function fillEmptyParameters(url, page) {
  return url.replace(/([?&])([A-Za-z_]+)=(?=&|$)/g, (match, separator, name) => {
    const fill = EMPTY_PARAMETER_VALUES[name];
    const value = fill ? fill(page) : undefined;
    return value === undefined || value === null || value === '' ? match : separator + name + '=' + encodeURIComponent(value);
  });
}

export function secureUrl(url) {
  const trimmed = (url || '').trim();
  if (trimmed.indexOf('//') === 0) {
    return 'https:' + trimmed;
  }
  return window.location.protocol === 'https:' ? trimmed.replace(/^http:\/\//i, 'https://') : trimmed;
}
