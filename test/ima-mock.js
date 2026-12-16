(function () {
  var AdEventType = { STARTED: 'start', IMPRESSION: 'impression', FIRST_QUARTILE: 'firstquartile', MIDPOINT: 'midpoint', THIRD_QUARTILE: 'thirdquartile', COMPLETE: 'complete', CLICK: 'click', PAUSED: 'pause', RESUMED: 'resume', SKIPPED: 'skip', USER_CLOSE: 'userClose', ALL_ADS_COMPLETED: 'allAdsCompleted' };
  function Emitter() {
    this.listeners = {};
  }
  Emitter.prototype.addEventListener = function (type, handler) {
    this.listeners[type] = handler;
  };
  Emitter.prototype.fire = function (type, event) {
    if (this.listeners[type]) {
      this.listeners[type](event);
    }
  };
  function AdsManager() {
    Emitter.call(this);
  }
  AdsManager.prototype = Object.create(Emitter.prototype);
  AdsManager.prototype.init = function () {};
  AdsManager.prototype.setVolume = function (volume) {
    window.imaVolume = volume;
  };
  AdsManager.prototype.resize = function () {};
  AdsManager.prototype.destroy = function () {};
  AdsManager.prototype.start = function () {
    var manager = this;
    ['IMPRESSION', 'STARTED', 'FIRST_QUARTILE', 'MIDPOINT', 'THIRD_QUARTILE', 'COMPLETE', 'ALL_ADS_COMPLETED'].forEach(function (name, index) {
      setTimeout(function () {
        manager.fire(AdEventType[name], {});
      }, 50 + index * 60);
    });
  };
  function AdsLoader() {
    Emitter.call(this);
  }
  AdsLoader.prototype = Object.create(Emitter.prototype);
  AdsLoader.prototype.destroy = function () {};
  AdsLoader.prototype.requestAds = function (request) {
    var loader = this;
    window.imaRequests = (window.imaRequests || []).concat(request.adTagUrl);
    setTimeout(function () {
      if (/nofill/.test(request.adTagUrl)) {
        loader.fire('adError', {
          getError: function () {
            return {
              getVastErrorCode: function () {
                return 303;
              },
              getMessage: function () {
                return 'No ads VAST response';
              },
            };
          },
        });
      } else {
        loader.fire('adsManagerLoaded', {
          getAdsManager: function () {
            return new AdsManager();
          },
        });
      }
    }, 30);
  };
  window.google = {
    ima: {
      settings: { setVpaidMode: function () {} },
      ImaSdkSettings: { VpaidMode: { ENABLED: 1, INSECURE: 2 } },
      AdDisplayContainer: function () {
        this.initialize = function () {};
        this.destroy = function () {};
      },
      AdsLoader: AdsLoader,
      AdsRequest: function () {
        this.setAdWillAutoPlay = function () {};
        this.setAdWillPlayMuted = function () {};
      },
      AdsRenderingSettings: function () {},
      AdsManagerLoadedEvent: { Type: { ADS_MANAGER_LOADED: 'adsManagerLoaded' } },
      AdErrorEvent: { Type: { AD_ERROR: 'adError' } },
      AdEvent: { Type: AdEventType },
      ViewMode: { NORMAL: 'normal' },
    },
  };
})();
