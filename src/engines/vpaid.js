import { AdError, VastError } from '../errors.js';

const REQUIRED_METHODS = ['handshakeVersion', 'initAd', 'startAd', 'stopAd', 'subscribe'];
const STOP_GRACE_MS = 2000;

function loadCreative(frame, url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const frameWindow = frame.contentWindow;
    const frameDocument = frameWindow.document;
    frameDocument.open();
    frameDocument.write('<!DOCTYPE html><html><head></head><body></body></html>');
    frameDocument.close();
    const timer = setTimeout(() => reject(new AdError(VastError.VPAID, 'Ad script did not load in time')), timeoutMs);
    const script = frameDocument.createElement('script');
    script.src = url;
    script.onerror = () => {
      clearTimeout(timer);
      reject(new AdError(VastError.VPAID, 'Ad script failed to load'));
    };
    script.onload = () => {
      clearTimeout(timer);
      const creative = typeof frameWindow.getVPAIDAd === 'function' ? frameWindow.getVPAIDAd() : null;
      if (!creative || REQUIRED_METHODS.some((method) => typeof creative[method] !== 'function')) {
        reject(new AdError(VastError.VPAID, 'Ad script is not a VPAID ad'));
      } else {
        resolve(creative);
      }
    };
    frameDocument.head.appendChild(script);
  });
}

/** Runs a VPAID 2 JavaScript ad, which draws and plays itself inside the stage. */
export function playVpaid(player, ad, vpaidFile, tracker) {
  const stage = player.stage;
  const config = player.config;
  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  stage.root.appendChild(frame);
  tracker.assetUrl = vpaidFile.url;

  let creative = null;
  let finish = function () {};

  const done = new Promise((resolve, reject) => {
    let ended = false;
    let phaseTimer = 0;
    let lifetimeTimer = 0;
    const stopListeningToResize = stage.onResize((size) => {
      if (creative && creative.resizeAd) {
        creative.resizeAd(size.width, size.height, 'normal');
      }
    });

    finish = (outcome, error) => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(phaseTimer);
      clearTimeout(lifetimeTimer);
      stopListeningToResize();
      if (frame.parentNode) {
        frame.parentNode.removeChild(frame);
      }
      if (error) {
        error.afterImpression = tracker.impressed;
        reject(error);
      } else {
        resolve(outcome);
      }
    };

    const expectWithin = (timeoutMs, what) => {
      clearTimeout(phaseTimer);
      phaseTimer = setTimeout(() => finish(null, new AdError(VastError.VPAID, 'VPAID ad did not ' + what + ' in time')), timeoutMs);
    };

    const safely = (action) => {
      try {
        action();
      } catch (error) {
        finish(null, new AdError(VastError.VPAID, 'VPAID ad threw: ' + (error && error.message)));
      }
    };

    const handlers = {
      AdLoaded: () => {
        expectWithin(config.vpaidTimeout, 'start');
        safely(() => creative.startAd());
      },
      AdStarted: () => {
        clearTimeout(phaseTimer);
        stage.showAd(true);
        lifetimeTimer = setTimeout(() => safely(() => creative.stopAd()), config.maxAdSeconds * 1000);
      },
      AdImpression: () => {
        stage.showAd(true);
        tracker.impression();
      },
      AdVideoStart: () => tracker.start(),
      AdVideoFirstQuartile: () => tracker.quartile('firstQuartile'),
      AdVideoMidpoint: () => tracker.quartile('midpoint'),
      AdVideoThirdQuartile: () => tracker.quartile('thirdQuartile'),
      AdVideoComplete: () => tracker.complete(),
      AdPaused: () => tracker.paused(true),
      AdPlaying: () => tracker.paused(false),
      AdSkipped: () => {
        tracker.skip();
        finish('skip');
      },
      AdUserClose: () => {
        tracker.close();
        finish('close');
      },
      AdStopped: () => finish(tracker.fired.complete ? 'complete' : 'stopped'),
      AdClickThru: (url, id, playerHandles) => {
        tracker.click();
        const target = url || ad.linear.clickThrough;
        if (playerHandles && target) {
          window.open(target, '_blank', 'noopener');
        }
      },
      AdError: (message) => finish(null, new AdError(VastError.VPAID, 'VPAID ad reported: ' + message)),
    };

    loadCreative(frame, vpaidFile.url, config.vpaidTimeout).then(
      (loaded) => {
        if (ended) {
          return;
        }
        creative = loaded;
        safely(() => {
          creative.handshakeVersion('2.0');
          Object.keys(handlers).forEach((event) => creative.subscribe(handlers[event], event));
          const size = stage.size();
          expectWithin(config.vpaidTimeout, 'load');
          creative.initAd(
            size.width,
            size.height,
            'normal',
            config.desiredBitrate,
            { AdParameters: ad.linear.adParameters },
            { slot: stage.slot, videoSlot: stage.video, videoSlotCanAutoPlay: true }
          );
          if (player.muted && creative.setAdVolume) {
            creative.setAdVolume(0);
          }
        });
      },
      (error) => finish(null, error)
    );
  });

  const stopThenFinish = (outcome) => {
    if (creative) {
      try {
        creative.stopAd();
      } catch (error) {}
    }
    setTimeout(() => finish(outcome), STOP_GRACE_MS);
  };

  return {
    done,
    setMuted: (isMuted) => {
      if (creative && creative.setAdVolume) {
        creative.setAdVolume(isMuted ? 0 : 1);
      }
      tracker.muted(isMuted);
    },
    skip: () => (creative && creative.skipAd ? creative.skipAd() : stopThenFinish('skip')),
    close: () => {
      tracker.close();
      stopThenFinish('close');
    },
    click: () => {},
  };
}
