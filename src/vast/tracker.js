import { expandMacros, playheadClock } from './macros.js';
import { offsetToSeconds } from './parse.js';

const pendingPixels = [];

export function firePixels(urls, macroValues) {
  (urls || []).forEach((url) => {
    const pixel = new Image();
    pendingPixels.push(pixel);
    pixel.onload = pixel.onerror = () => pendingPixels.splice(pendingPixels.indexOf(pixel), 1);
    pixel.src = expandMacros(url, macroValues);
  });
}

const QUARTILES = [
  ['firstQuartile', 0.25],
  ['midpoint', 0.5],
  ['thirdQuartile', 0.75],
];

/** Fires the tracking urls of an ad together with those of every wrapper that led to it. */
export class Tracker {
  constructor(wrapperChain, inlineAd, onEvent) {
    const ads = wrapperChain.concat(inlineAd ? [inlineAd] : []);
    this.impressionUrls = [];
    this.clickTrackingUrls = [];
    this.tracking = {};
    this.fired = {};
    this.playhead = 0;
    this.assetUrl = '';
    this.onEvent = onEvent || function () {};
    ads.forEach((ad) => {
      this.impressionUrls = this.impressionUrls.concat(ad.impressionUrls);
      if (ad.linear) {
        this.clickTrackingUrls = this.clickTrackingUrls.concat(ad.linear.clickTrackingUrls);
        Object.keys(ad.linear.tracking).forEach((event) => {
          this.tracking[event] = (this.tracking[event] || []).concat(ad.linear.tracking[event]);
        });
      }
    });
  }

  macroValues() {
    return { CONTENTPLAYHEAD: playheadClock(this.playhead), ADPLAYHEAD: playheadClock(this.playhead), ASSETURI: this.assetUrl };
  }

  urlsFor(event) {
    return (this.tracking[event] || []).map((entry) => entry.url);
  }

  once(event, urls) {
    if (this.fired[event]) {
      return false;
    }
    this.fired[event] = true;
    firePixels(urls, this.macroValues());
    this.onEvent(event);
    return true;
  }

  repeatable(event) {
    firePixels(this.urlsFor(event), this.macroValues());
    this.onEvent(event);
  }

  impression() {
    if (this.once('impression', this.impressionUrls)) {
      this.once('creativeView', this.urlsFor('creativeView'));
    }
  }

  get impressed() {
    return !!this.fired.impression;
  }

  start() {
    this.impression();
    this.once('start', this.urlsFor('start'));
  }

  quartile(event) {
    this.once(event, this.urlsFor(event));
  }

  complete() {
    this.once('complete', this.urlsFor('complete'));
  }

  skip() {
    this.once('skip', this.urlsFor('skip'));
  }

  close() {
    this.once('close', this.urlsFor('closeLinear').concat(this.urlsFor('close')));
  }

  click() {
    firePixels(this.clickTrackingUrls, this.macroValues());
    this.onEvent('click');
  }

  muted(isMuted) {
    this.repeatable(isMuted ? 'mute' : 'unmute');
  }

  paused(isPaused) {
    this.repeatable(isPaused ? 'pause' : 'resume');
  }

  timeUpdate(currentSeconds, durationSeconds) {
    this.playhead = currentSeconds;
    if (!durationSeconds) {
      return;
    }
    QUARTILES.forEach(([event, share]) => {
      if (currentSeconds >= durationSeconds * share) {
        this.quartile(event);
      }
    });
    (this.tracking.progress || []).forEach((entry, index) => {
      const dueAt = offsetToSeconds(entry.offset, durationSeconds);
      if (dueAt !== null && currentSeconds >= dueAt && !this.fired['progress' + index]) {
        this.fired['progress' + index] = true;
        firePixels([entry.url], this.macroValues());
      }
    });
  }
}
