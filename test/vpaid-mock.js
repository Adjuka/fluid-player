var shouldFail = /fail=1/.test(document.currentScript ? document.currentScript.src : '');
window.getVPAIDAd = function () {
  var listeners = {};
  var fire = function (event) {
    var args = Array.prototype.slice.call(arguments, 1);
    if (listeners[event]) {
      listeners[event].apply(null, args);
    }
  };
  var later = function (event, delay) {
    setTimeout(function () {
      fire(event);
    }, delay);
  };
  return {
    handshakeVersion: function () {
      return '2.0';
    },
    subscribe: function (handler, event) {
      listeners[event] = handler;
    },
    unsubscribe: function (event) {
      delete listeners[event];
    },
    initAd: function (width, height, viewMode, bitrate, creativeData, environment) {
      window.parent.vpaidInit = { width: width, hasSlot: !!environment.slot, hasVideo: !!environment.videoSlot, parameters: creativeData.AdParameters };
      if (shouldFail) {
        setTimeout(function () {
          fire('AdError', 'mock failure');
        }, 50);
      } else {
        later('AdLoaded', 50);
      }
    },
    startAd: function () {
      later('AdStarted', 20);
      later('AdImpression', 40);
      later('AdVideoStart', 60);
      later('AdVideoFirstQuartile', 200);
      later('AdVideoMidpoint', 300);
      later('AdVideoThirdQuartile', 400);
      later('AdVideoComplete', 500);
      later('AdStopped', 550);
    },
    stopAd: function () {
      later('AdStopped', 10);
    },
    setAdVolume: function (volume) {
      window.parent.vpaidVolume = volume;
    },
    resizeAd: function () {},
  };
};
