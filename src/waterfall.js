import { AdError, VastError } from './errors.js';
import { fetchVast } from './vast/fetch.js';
import { parseVast } from './vast/parse.js';
import { firePixels, Tracker } from './vast/tracker.js';
import { findVpaidFile, playLinear, rankMediaFiles } from './engines/linear.js';
import { playVpaid } from './engines/vpaid.js';
import { isGoogleAdUrl, loadImaSdk, playIma } from './engines/ima.js';

async function runEngine(player, tag, engine, tracker, start) {
  if (player.stopped) {
    throw new AdError(VastError.UNDEFINED, 'Player was stopped');
  }
  player.stage.resetVideo();
  player.emit('loaded', { tag, engine });
  const session = start(tracker);
  player.session = session;
  try {
    return await session.done;
  } finally {
    player.session = null;
    player.stage.showAd(false);
    player.stage.resetVideo();
  }
}

function trackerFor(player, tag, engine, wrapperChain, inlineAd) {
  return new Tracker(wrapperChain, inlineAd, (event) => player.emit(event, { tag, engine }));
}

function playInline(player, tag, ad, wrapperChain) {
  if (!ad.linear) {
    throw new AdError(VastError.NOT_LINEAR, 'Ad is not a video ad');
  }
  const hasVideoFile = rankMediaFiles(player.stage.video, ad.linear.mediaFiles, player.stage.size().width).length > 0;
  const vpaidFile = player.config.allowVpaid ? findVpaidFile(ad.linear.mediaFiles) : null;
  if (hasVideoFile) {
    return runEngine(player, tag, 'video', trackerFor(player, tag, 'video', wrapperChain, ad), (tracker) => playLinear(player, ad, tracker));
  }
  if (vpaidFile) {
    return runEngine(player, tag, 'vpaid', trackerFor(player, tag, 'vpaid', wrapperChain, ad), (tracker) =>
      playVpaid(player, ad, vpaidFile, tracker)
    );
  }
  throw new AdError(VastError.MEDIA_UNSUPPORTED, 'Ad has no file this browser can play');
}

export async function playThroughIma(player, tag, url, wrapperChain) {
  return runEngine(player, tag, 'ima', trackerFor(player, tag, 'ima', wrapperChain, null), (tracker) => playIma(player, url, tracker));
}

async function playWrapper(player, tag, ad, wrapperChain) {
  if (!ad.wrapperUrl) {
    throw new AdError(VastError.WRAPPER_GENERAL, 'Wrapper has no address to follow');
  }
  if (wrapperChain.length >= player.config.maxWrappers) {
    throw new AdError(VastError.WRAPPER_LIMIT, 'Too many wrappers in a row');
  }
  const chain = wrapperChain.concat(ad);
  const url = player.completeUrl(ad.wrapperUrl);
  if (tag.engine !== 'native' && isGoogleAdUrl(url)) {
    const imaAvailable = await loadImaSdk(player.config.vastTimeout).then(
      () => true,
      () => false
    );
    if (imaAvailable) {
      return playThroughIma(player, tag, url, chain);
    }
  }
  return playVast(player, tag, url, chain);
}

/** Tries every ad of a VAST answer in order and returns how the first one that showed ended. */
export async function playVast(player, tag, url, wrapperChain) {
  player.emit('request', { tag, url, depth: wrapperChain.length });
  const answer = await fetchVast(url, player.config.vastTimeout);
  if (!answer.trim()) {
    throw new AdError(VastError.NO_ADS, 'Ad server had no ad');
  }
  const vast = parseVast(answer);
  if (!vast.ads.length) {
    firePixels(vast.errorUrls, { ERRORCODE: VastError.NO_ADS });
    throw new AdError(VastError.NO_ADS, 'Ad server had no ad');
  }
  let lastError = null;
  for (let index = 0; index < vast.ads.length; index++) {
    const ad = vast.ads[index];
    try {
      return await (ad.isWrapper ? playWrapper(player, tag, ad, wrapperChain) : playInline(player, tag, ad, wrapperChain));
    } catch (error) {
      const adError = error instanceof AdError ? error : new AdError(VastError.UNDEFINED, String((error && error.message) || error));
      firePixels(ad.errorUrls, { ERRORCODE: adError.code });
      if (!adError.reported) {
        adError.reported = true;
        player.emit('adError', { tag, adSystem: ad.adSystem, code: adError.code, message: adError.message, url: ad.wrapperUrl || url });
      }
      if (adError.afterImpression || player.stopped) {
        throw adError;
      }
      lastError = adError;
    }
  }
  throw lastError;
}
