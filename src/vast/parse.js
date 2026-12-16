import { AdError, VastError } from '../errors.js';
import { secureUrl } from './macros.js';

const childrenNamed = (node, name) => (node ? Array.prototype.filter.call(node.children, (child) => child.localName === name) : []);
const firstNamed = (node, name) => childrenNamed(node, name)[0];
const descendantsNamed = (node, name) => (node ? Array.prototype.slice.call(node.getElementsByTagName(name)) : []);
const textOf = (node) => ((node && node.textContent) || '').trim();
const urlsOf = (nodes) => nodes.map(textOf).filter(Boolean).map(secureUrl);
const isTrue = (value, fallback) => (value === null || value === undefined ? fallback : /^(true|1)$/i.test(value));

export function clockToSeconds(clock) {
  const parts = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec((clock || '').trim());
  return parts ? Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) : 0;
}

/** Offsets come as a clock time or as a percentage of the ad's length. */
export function offsetToSeconds(offset, durationSeconds) {
  const text = (offset || '').trim();
  if (!text) {
    return null;
  }
  if (text.charAt(text.length - 1) === '%') {
    return durationSeconds ? (parseFloat(text) / 100) * durationSeconds : null;
  }
  return clockToSeconds(text);
}

function parseMediaFile(node) {
  return {
    url: secureUrl(textOf(node)),
    type: (node.getAttribute('type') || '').toLowerCase(),
    delivery: (node.getAttribute('delivery') || '').toLowerCase(),
    apiFramework: (node.getAttribute('apiFramework') || '').toUpperCase(),
    width: Number(node.getAttribute('width')) || 0,
    height: Number(node.getAttribute('height')) || 0,
    bitrate: Number(node.getAttribute('bitrate') || node.getAttribute('maxBitrate')) || 0,
  };
}

function parseTracking(linearNode) {
  const tracking = {};
  descendantsNamed(firstNamed(linearNode, 'TrackingEvents'), 'Tracking').forEach((node) => {
    const event = node.getAttribute('event');
    const url = textOf(node);
    if (event && url) {
      (tracking[event] = tracking[event] || []).push({ url: secureUrl(url), offset: node.getAttribute('offset') });
    }
  });
  return tracking;
}

function parseLinear(linearNode) {
  const clicks = firstNamed(linearNode, 'VideoClicks');
  return {
    durationSeconds: clockToSeconds(textOf(firstNamed(linearNode, 'Duration'))),
    skipOffset: linearNode.getAttribute('skipoffset'),
    mediaFiles: descendantsNamed(firstNamed(linearNode, 'MediaFiles'), 'MediaFile').map(parseMediaFile).filter((file) => file.url),
    tracking: parseTracking(linearNode),
    clickThrough: secureUrl(textOf(firstNamed(clicks, 'ClickThrough'))),
    clickTrackingUrls: urlsOf(childrenNamed(clicks, 'ClickTracking')),
    adParameters: textOf(firstNamed(linearNode, 'AdParameters')),
  };
}

function findLinear(bodyNode) {
  const creatives = childrenNamed(firstNamed(bodyNode, 'Creatives'), 'Creative');
  for (let index = 0; index < creatives.length; index++) {
    const linearNode = firstNamed(creatives[index], 'Linear');
    if (linearNode) {
      return parseLinear(linearNode);
    }
  }
  return null;
}

function parseAd(adNode) {
  const wrapperNode = firstNamed(adNode, 'Wrapper');
  const bodyNode = wrapperNode || firstNamed(adNode, 'InLine');
  if (!bodyNode) {
    return null;
  }
  return {
    id: adNode.getAttribute('id') || '',
    sequence: Number(adNode.getAttribute('sequence')) || 0,
    adSystem: textOf(firstNamed(bodyNode, 'AdSystem')),
    isWrapper: !!wrapperNode,
    wrapperUrl: wrapperNode ? secureUrl(textOf(firstNamed(wrapperNode, 'VASTAdTagURI'))) : '',
    followAdditionalWrappers: wrapperNode ? isTrue(wrapperNode.getAttribute('followAdditionalWrappers'), true) : true,
    errorUrls: urlsOf(childrenNamed(bodyNode, 'Error')),
    impressionUrls: urlsOf(childrenNamed(bodyNode, 'Impression')),
    linear: findLinear(bodyNode),
  };
}

export function parseVast(xmlText) {
  const document = new DOMParser().parseFromString(xmlText, 'text/xml');
  const root = document.documentElement;
  if (!root || root.localName !== 'VAST' || document.getElementsByTagName('parsererror').length) {
    throw new AdError(VastError.XML_PARSE, 'Answer is not a VAST document');
  }
  const ads = childrenNamed(root, 'Ad').map(parseAd).filter(Boolean);
  ads.sort((first, second) => (first.sequence || 0) - (second.sequence || 0));
  return { ads, errorUrls: urlsOf(childrenNamed(root, 'Error')) };
}
