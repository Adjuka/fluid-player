import { AdError, VastError } from '../errors.js';
import { offsetToSeconds } from '../vast/parse.js';

const STREAM_TYPES = /mpegurl|dash\+xml/;

function canPlay(video, file) {
  if (file.apiFramework === 'VPAID' || !file.type || /javascript|flash/.test(file.type)) {
    return false;
  }
  return video.canPlayType(file.type) !== '';
}

/** Best first: progressive files before streams, then the rendition closest to the box it plays in. */
export function rankMediaFiles(video, mediaFiles, stageWidth) {
  const wantedWidth = stageWidth * Math.min(window.devicePixelRatio || 1, 2);
  return mediaFiles
    .filter((file) => canPlay(video, file))
    .sort((first, second) => {
      const streamDifference = Number(STREAM_TYPES.test(first.type)) - Number(STREAM_TYPES.test(second.type));
      if (streamDifference) {
        return streamDifference;
      }
      return Math.abs((first.width || wantedWidth) - wantedWidth) - Math.abs((second.width || wantedWidth) - wantedWidth);
    });
}

export function findVpaidFile(mediaFiles) {
  return mediaFiles.filter((file) => file.apiFramework === 'VPAID' && /javascript/.test(file.type))[0];
}

/** Plays a plain video file ad. Resolves with how it ended, rejects when it could not be shown. */
export function playLinear(player, ad, tracker) {
  const stage = player.stage;
  const video = stage.video;
  const config = player.config;
  const files = rankMediaFiles(video, ad.linear.mediaFiles, stage.size().width);
  let finish;

  const done = new Promise((resolve, reject) => {
    if (!files.length) {
      reject(new AdError(VastError.MEDIA_UNSUPPORTED, 'No video file this browser can play'));
      return;
    }

    let fileIndex = 0;
    let startTimer = 0;
    let stallTimer = 0;
    let lastPlayhead = -1;
    let ended = false;
    const listeners = [];
    const listen = (target, event, handler) => {
      target.addEventListener(event, handler);
      listeners.push([target, event, handler]);
    };
    const duration = () => (isFinite(video.duration) && video.duration > 0 ? video.duration : ad.linear.durationSeconds);
    const skippableAt = () => {
      const fromAd = offsetToSeconds(ad.linear.skipOffset, duration());
      return fromAd === null ? config.skipAfterSeconds : fromAd;
    };

    finish = (outcome, error) => {
      if (ended) {
        return;
      }
      ended = true;
      clearTimeout(startTimer);
      clearInterval(stallTimer);
      listeners.forEach(([target, event, handler]) => target.removeEventListener(event, handler));
      if (error) {
        error.afterImpression = tracker.impressed;
        reject(error);
      } else {
        resolve(outcome);
      }
    };

    const load = () => {
      tracker.assetUrl = files[fileIndex].url;
      video.muted = player.muted;
      video.src = files[fileIndex].url;
      video.load();
      clearTimeout(startTimer);
      startTimer = setTimeout(() => tryNextFile(new AdError(VastError.MEDIA_TIMEOUT, 'Video did not start in time')), config.mediaTimeout);
      const playing = video.play();
      if (playing && playing.catch) {
        playing.catch((reason) => {
          if (reason && reason.name === 'NotAllowedError' && !video.muted) {
            player.setMuted(true);
            video.play().catch(() => tryNextFile(new AdError(VastError.LINEAR_GENERAL, 'Browser refused to autoplay')));
          }
        });
      }
    };

    const tryNextFile = (error) => {
      if (!tracker.impressed && ++fileIndex < files.length) {
        load();
      } else {
        finish(null, error);
      }
    };

    listen(video, 'playing', () => {
      clearTimeout(startTimer);
      if (!tracker.impressed) {
        stage.showAd(true);
        stage.showOwnControls(!!ad.linear.clickThrough);
        tracker.start();
      }
    });
    listen(video, 'timeupdate', () => {
      tracker.timeUpdate(video.currentTime, duration());
      stage.showProgress(video.currentTime, duration(), skippableAt());
    });
    listen(video, 'ended', () => {
      tracker.complete();
      finish('complete');
    });
    listen(video, 'error', () => {
      const failure = video.error && video.error.code === 4 ? VastError.MEDIA_NOT_FOUND : VastError.MEDIA_DISPLAY;
      tryNextFile(new AdError(failure, 'Video file failed to load or decode'));
    });
    listen(document, 'visibilitychange', () => {
      if (!tracker.impressed) {
        return;
      }
      if (document.hidden) {
        video.pause();
        tracker.paused(true);
      } else {
        video.play().catch(() => {});
        tracker.paused(false);
      }
    });

    stallTimer = setInterval(() => {
      if (!tracker.impressed || video.paused) {
        return;
      }
      if (video.currentTime === lastPlayhead) {
        finish(null, new AdError(VastError.MEDIA_TIMEOUT, 'Video stalled'));
      }
      lastPlayhead = video.currentTime;
    }, config.stallTimeout);

    load();
  });

  return {
    done,
    setMuted: (isMuted) => {
      video.muted = isMuted;
      tracker.muted(isMuted);
    },
    skip: () => {
      tracker.skip();
      finish('skip');
    },
    close: () => {
      tracker.close();
      finish('close');
    },
    click: () => {
      tracker.click();
      window.open(ad.linear.clickThrough, '_blank', 'noopener');
    },
  };
}
