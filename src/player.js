import { Stage } from './ui/stage.js';
import { expandMacros, fillEmptyParameters } from './vast/macros.js';
import { loadImaSdk } from './engines/ima.js';
import { playThroughIma, playVast } from './waterfall.js';

const DEFAULT_LABELS = {
  ad: 'Ad',
  skip: 'Skip ad',
  skipIn: 'Skip in %s',
  mute: 'Mute',
  unmute: 'Unmute',
  close: '✕',
};

function defaultsFor(layout) {
  return {
    tags: [],
    layout,
    muted: true,
    closable: layout === 'corner',
    collapseWhenEmpty: layout === 'corner',
    startWhenVisible: layout !== 'corner',
    rounds: 1,
    pauseBetweenAdsMs: 2000,
    pauseAfterEmptyMs: 30000,
    vastTimeout: 8000,
    mediaTimeout: 8000,
    vpaidTimeout: 10000,
    stallTimeout: 8000,
    maxWrappers: 8,
    maxAdSeconds: 180,
    desiredBitrate: 1500,
    skipAfterSeconds: null,
    allowVpaid: true,
    imaVpaidMode: 'insecure',
    pageUrl: window.location.href,
    consent: {},
    debug: false,
  };
}

function normaliseTag(tag, index) {
  const entry = typeof tag === 'string' ? { url: tag } : tag;
  return { index, name: entry.name || 'tag' + (index + 1), url: entry.url, engine: entry.engine || 'auto' };
}

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export class Player {
  constructor(options) {
    const layout = options.layout === 'corner' ? 'corner' : 'inline';
    this.config = Object.assign(defaultsFor(layout), options);
    this.config.labels = Object.assign({}, DEFAULT_LABELS, options.labels);
    this.tags = this.config.tags.map(normaliseTag);
    this.muted = this.config.muted;
    this.handlers = {};
    this.session = null;
    this.stopped = false;
    this.started = false;
    const container = typeof options.container === 'string' ? document.querySelector(options.container) : options.container;
    this.stage = new Stage(layout === 'corner' ? document.body : container, this.config, {
      toggleMute: () => this.setMuted(!this.muted),
      close: () => this.close(),
      skip: () => this.session && this.session.skip(),
      click: () => this.session && this.session.click(),
    });
    this.stage.setMuted(this.muted);
    if (this.config.autoStart !== false) {
      Promise.resolve().then(() => this.start());
    }
  }

  on(event, handler) {
    (this.handlers[event] = this.handlers[event] || []).push(handler);
    return this;
  }

  emit(event, detail) {
    if (this.config.debug) {
      console.log('[AdjukaPlayer] ' + event, detail || '');
    }
    (this.handlers[event] || []).concat(this.handlers['*'] || []).forEach((handler) => {
      try {
        handler(detail || {}, event);
      } catch (error) {
        console.error(error);
      }
    });
  }

  completeUrl(url) {
    const size = this.stage.size();
    const consent = this.config.consent;
    const pageUrl = this.config.pageUrl;
    const expanded = expandMacros(url, {
      PAGEURL: pageUrl,
      DOMAIN: pageUrl.replace(/^[a-z]+:\/\//i, '').split('/')[0],
      WIDTH: size.width,
      HEIGHT: size.height,
      GDPR: consent.gdpr,
      GDPR_CONSENT: consent.tcString,
      US_PRIVACY: consent.usPrivacy,
    });
    return fillEmptyParameters(expanded, {
      url: pageUrl,
      width: size.width,
      height: size.height,
      gdpr: consent.tcString,
      consent: consent.gdpr,
      usPrivacy: consent.usPrivacy,
    });
  }

  start() {
    if (this.started) {
      return this;
    }
    this.started = true;
    if (!this.config.startWhenVisible || !window.IntersectionObserver) {
      this.runRounds();
      return this;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          this.runRounds();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(this.stage.root);
    return this;
  }

  async playTag(tag) {
    const url = this.completeUrl(tag.url);
    if (tag.engine === 'ima') {
      await loadImaSdk(this.config.vastTimeout);
      this.emit('request', { tag, url, depth: 0 });
      return playThroughIma(this, tag, url, []);
    }
    return playVast(this, tag, url, []);
  }

  async playFirstFillingTag() {
    for (let index = 0; index < this.tags.length && !this.stopped; index++) {
      const tag = this.tags[index];
      try {
        const outcome = await this.playTag(tag);
        this.emit('adEnded', { tag, outcome });
        return true;
      } catch (error) {
        if (error.afterImpression) {
          this.emit('adEnded', { tag, outcome: 'error', code: error.code, message: error.message });
          return true;
        }
        this.emit('noFill', { tag, code: error.code, message: error.message });
      }
    }
    return false;
  }

  async runRounds() {
    for (let round = 1; round <= this.config.rounds && !this.stopped; round++) {
      const showedAd = await this.playFirstFillingTag();
      if (this.stopped) {
        break;
      }
      if (!showedAd) {
        this.emit('empty', { round });
      }
      if (round < this.config.rounds) {
        await wait(showedAd ? this.config.pauseBetweenAdsMs : this.config.pauseAfterEmptyMs);
      }
    }
    if (!this.stopped) {
      this.emit('finished');
    }
  }

  setMuted(isMuted) {
    this.muted = isMuted;
    this.stage.setMuted(isMuted);
    if (this.session) {
      this.session.setMuted(isMuted);
    }
    return this;
  }

  close() {
    this.stopped = true;
    if (this.session) {
      this.session.close();
    }
    this.stage.showAd(false);
    this.stage.root.classList.add('ajp-collapsed');
    this.emit('closed');
  }

  destroy() {
    this.stopped = true;
    if (this.session) {
      this.session.close();
    }
    this.stage.destroy();
  }
}
