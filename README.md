# AdJuKa Player

A small ads-only video player for adjuka.com and findsteamid.com. It replaces the Fluid Player fork on the `master` branch: about 23 KB minified (9 KB gzipped) instead of 211 KB, with only what an ad slot needs.

## What it does

- **Waterfall**: tags are tried top to bottom until one shows an ad. Every ad inside one VAST answer is tried as well, so an ad server's own fallback list is used in full.
- **VAST 2, 3 and 4**: wrappers, error codes sent back to every wrapper, macros such as `[CACHEBUSTING]`, `[ERRORCODE]` and `[PAGEURL]`, quartile, skip, click, mute and pause tracking.
- **VPAID 2 JavaScript ads**, with timeouts on every step.
- **Google IMA**: a wrapper that points at Google is handed to the IMA SDK, because Google's demand only fills through it. The SDK is downloaded only when a tag needs it. The wrappers before it still get their impression and tracking calls.
- **Recovery**: empty answers, HTTP errors, timeouts, CORS-only-without-cookies servers, missing video files (the next file is tried) and stalled playback all move on to the next ad.
- **Two layouts**: `inline` in the page, or `corner`, a closable box that stays hidden until an ad plays.

## Use

```html
<div id="ad"></div>
<script src="adjuka-player.min.js"></script>
<script>
  AdjukaPlayer.create({
    container: '#ad',
    layout: 'inline',
    rounds: 3,
    tags: [
      { name: 'first', url: 'https://example.com/vast?url=[PAGEURL]&cb=[CACHEBUSTING]' },
      { name: 'google', url: 'https://example.com/other', engine: 'ima' },
    ],
  }).on('impression', function (detail) {
    console.log('ad shown by', detail.tag.name);
  });
</script>
```

`engine` is `auto` (default), `ima` (whole tag through Google IMA) or `native` (never IMA).

Events: `request`, `loaded`, `impression`, `start`, `firstQuartile`, `midpoint`, `thirdQuartile`, `complete`, `skip`, `click`, `adError`, `noFill`, `adEnded`, `empty`, `finished`, `closed`. Listen to `*` for all of them.

## Build and test

```
npm install
npm run build
PLAYWRIGHT_PATH=/path/to/playwright npm test
```

The tests run the built file in Chrome against mock ad servers, a mock VPAID ad and a mock IMA SDK, at desktop and phone size.
