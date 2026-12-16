import { AdError, VastError } from '../errors.js';

function request(url, timeoutMs, withCredentials) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.timeout = timeoutMs;
    xhr.withCredentials = withCredentials;
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.responseText);
      } else {
        reject(new AdError(VastError.WRAPPER_GENERAL, 'Ad server answered HTTP ' + xhr.status));
      }
    };
    xhr.ontimeout = () => reject(new AdError(VastError.WRAPPER_TIMEOUT, 'Ad server did not answer in ' + timeoutMs + ' ms'));
    xhr.onerror = () => reject(new AdError(VastError.WRAPPER_GENERAL, 'blocked'));
    xhr.send();
  });
}

/** Cookies carry the user match that raises bids, so they are sent first; servers that answer with a wildcard CORS header only accept the request without them. */
export function fetchVast(url, timeoutMs) {
  return request(url, timeoutMs, true).catch((error) => {
    if (error.message !== 'blocked') {
      throw error;
    }
    return request(url, timeoutMs, false).catch((retryError) => {
      if (retryError.message === 'blocked') {
        throw new AdError(VastError.WRAPPER_GENERAL, 'Ad server unreachable or blocked by CORS');
      }
      throw retryError;
    });
  });
}
