import { AdError, VastError } from '../errors.js';

const SDK_URL = 'https://imasdk.googleapis.com/js/sdkloader/ima3.js';
const GOOGLE_AD_HOSTS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com)$/i;

let sdkLoading = null;

export function isGoogleAdUrl(url) {
  try {
    return GOOGLE_AD_HOSTS.test(new URL(url, window.location.href).hostname);
  } catch (error) {
    return false;
  }
}

export function loadImaSdk(timeoutMs) {
  if (window.google && window.google.ima) {
    return Promise.resolve();
  }
  if (!sdkLoading) {
    sdkLoading = new Promise((resolve, reject) => {
      const unavailable = () => {
        sdkLoading = null;
        reject(new AdError(VastError.UNDEFINED, 'Google IMA SDK could not be loaded'));
      };
      const timer = setTimeout(unavailable, timeoutMs);
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.async = true;
      script.onerror = () => {
        clearTimeout(timer);
        unavailable();
      };
      script.onload = () => {
        clearTimeout(timer);
        return window.google && window.google.ima ? resolve() : unavailable();
      };
      document.head.appendChild(script);
    });
  }
  return sdkLoading;
}

/** Lets Google's IMA SDK request and play a tag. Google's own demand only fills through this SDK. */
export function playIma(player, adTagUrl, tracker) {
  const ima = window.google.ima;
  const stage = player.stage;
  const config = player.config;
  let manager = null;
  let finish = function () {};

  const done = new Promise((resolve, reject) => {
    let ended = false;
    let startTimer = 0;
    ima.settings.setVpaidMode(ima.ImaSdkSettings.VpaidMode[config.imaVpaidMode === 'secure' ? 'ENABLED' : 'INSECURE']);
    const container = new ima.AdDisplayContainer(stage.slot, stage.video);
    container.initialize();
    const loader = new ima.AdsLoader(container);
    const stopListeningToResize = stage.onResize((size) => {
      if (manager) {
        manager.resize(size.width, size.height, ima.ViewMode.NORMAL);
      }
    });

    finish = (outcome, error) => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(startTimer);
      stopListeningToResize();
      try {
        if (manager) {
          manager.destroy();
        }
        loader.destroy();
        container.destroy();
      } catch (cleanupError) {}
      if (error) {
        error.afterImpression = tracker.impressed;
        reject(error);
      } else {
        resolve(outcome);
      }
    };

    const onAdError = (event) => {
      const failure = event.getError();
      const code = (failure.getVastErrorCode && failure.getVastErrorCode()) || VastError.UNDEFINED;
      finish(null, new AdError(code, 'IMA: ' + failure.getMessage()));
    };

    const Type = ima.AdEvent.Type;
    const onAdEvent = {};
    onAdEvent[Type.STARTED] = () => {
      clearTimeout(startTimer);
      stage.showAd(true);
      tracker.start();
    };
    onAdEvent[Type.IMPRESSION] = () => {
      stage.showAd(true);
      tracker.impression();
    };
    onAdEvent[Type.FIRST_QUARTILE] = () => tracker.quartile('firstQuartile');
    onAdEvent[Type.MIDPOINT] = () => tracker.quartile('midpoint');
    onAdEvent[Type.THIRD_QUARTILE] = () => tracker.quartile('thirdQuartile');
    onAdEvent[Type.COMPLETE] = () => tracker.complete();
    onAdEvent[Type.CLICK] = () => tracker.click();
    onAdEvent[Type.PAUSED] = () => tracker.paused(true);
    onAdEvent[Type.RESUMED] = () => tracker.paused(false);
    onAdEvent[Type.SKIPPED] = () => {
      tracker.skip();
      finish('skip');
    };
    onAdEvent[Type.USER_CLOSE] = () => {
      tracker.close();
      finish('close');
    };
    onAdEvent[Type.ALL_ADS_COMPLETED] = () => finish(tracker.fired.complete ? 'complete' : 'stopped');

    loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, onAdError, false);
    loader.addEventListener(
      ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED,
      (loadedEvent) => {
        if (ended) {
          return;
        }
        const rendering = new ima.AdsRenderingSettings();
        rendering.loadVideoTimeout = config.mediaTimeout;
        manager = loadedEvent.getAdsManager(stage.video, rendering);
        manager.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, onAdError);
        Object.keys(onAdEvent).forEach((type) => manager.addEventListener(type, onAdEvent[type]));
        try {
          const size = stage.size();
          manager.init(size.width, size.height, ima.ViewMode.NORMAL);
          manager.setVolume(player.muted ? 0 : 1);
          manager.start();
        } catch (error) {
          finish(null, new AdError(VastError.UNDEFINED, 'IMA could not start the ad'));
        }
      },
      false
    );

    const size = stage.size();
    const request = new ima.AdsRequest();
    request.adTagUrl = adTagUrl;
    request.linearAdSlotWidth = size.width;
    request.linearAdSlotHeight = size.height;
    request.nonLinearAdSlotWidth = size.width;
    request.nonLinearAdSlotHeight = size.height;
    request.vastLoadTimeout = config.vastTimeout;
    if (config.pageUrl) {
      request.pageUrl = config.pageUrl;
    }
    request.setAdWillAutoPlay(true);
    request.setAdWillPlayMuted(player.muted);
    startTimer = setTimeout(
      () => finish(null, new AdError(VastError.MEDIA_TIMEOUT, 'IMA did not start an ad in time')),
      config.vastTimeout + config.mediaTimeout
    );
    loader.requestAds(request);
  });

  return {
    done,
    setMuted: (isMuted) => {
      if (manager) {
        manager.setVolume(isMuted ? 0 : 1);
      }
      tracker.muted(isMuted);
    },
    skip: () => manager && manager.skip(),
    close: () => {
      tracker.close();
      finish('close');
    },
    click: () => {},
  };
}
