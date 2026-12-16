import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pixelHits = [];

const inline = (origin, name, media) => `<?xml version="1.0"?><VAST version="3.0"><Ad id="${name}"><InLine><AdSystem>Mock</AdSystem>
<Error><![CDATA[${origin}/px?e=${name}-error-[ERRORCODE]]]></Error>
<Impression><![CDATA[${origin}/px?e=${name}-impression&cb=[CACHEBUSTING]]]></Impression>
<Creatives><Creative><Linear skipoffset="00:00:01"><Duration>00:00:03</Duration>
<TrackingEvents>
<Tracking event="start"><![CDATA[${origin}/px?e=${name}-start]]></Tracking>
<Tracking event="firstQuartile"><![CDATA[${origin}/px?e=${name}-firstQuartile]]></Tracking>
<Tracking event="midpoint"><![CDATA[${origin}/px?e=${name}-midpoint]]></Tracking>
<Tracking event="thirdQuartile"><![CDATA[${origin}/px?e=${name}-thirdQuartile]]></Tracking>
<Tracking event="complete"><![CDATA[${origin}/px?e=${name}-complete]]></Tracking>
<Tracking event="skip"><![CDATA[${origin}/px?e=${name}-skip]]></Tracking>
</TrackingEvents>
<VideoClicks><ClickThrough><![CDATA[${origin}/landing]]></ClickThrough><ClickTracking><![CDATA[${origin}/px?e=${name}-click]]></ClickTracking></VideoClicks>
<MediaFiles>${media}</MediaFiles></Linear></Creative></Creatives></InLine></Ad></VAST>`;

const wrapper = (origin, name, target) => `<Ad id="${name}"><Wrapper fallbackOnNoAd="true"><AdSystem>MockWrapper</AdSystem>
<VASTAdTagURI><![CDATA[${target}]]></VASTAdTagURI>
<Error><![CDATA[${origin}/px?e=${name}-error-[ERRORCODE]]]></Error>
<Impression><![CDATA[${origin}/px?e=${name}-impression]]></Impression>
<Creatives><Creative><Linear><TrackingEvents><Tracking event="complete"><![CDATA[${origin}/px?e=${name}-complete]]></Tracking></TrackingEvents></Linear></Creative></Creatives>
</Wrapper></Ad>`;

const mp4 = (origin) => `<MediaFile delivery="progressive" type="video/mp4" width="320" height="180"><![CDATA[${origin}/test/media/ad.mp4]]></MediaFile>`;

function vastFor(name, origin) {
  const document = (ads) => `<?xml version="1.0"?><VAST version="3.0">${ads}</VAST>`;
  switch (name) {
    case 'inline':
      return inline(origin, 'inline', mp4(origin));
    case 'wrapper':
      return document(wrapper(origin, 'outer', origin + '/vast/wrapper2'));
    case 'wrapper2':
      return document(wrapper(origin, 'middle', origin + '/vast/inline'));
    case 'empty':
      return `<?xml version="1.0"?><VAST version="3.0"><Error><![CDATA[${origin}/px?e=empty-error-[ERRORCODE]]]></Error></VAST>`;
    case 'badmedia':
      return inline(origin, 'badmedia', `<MediaFile delivery="progressive" type="video/mp4" width="320" height="180"><![CDATA[${origin}/missing.mp4]]></MediaFile>`);
    case 'secondfile':
      return inline(origin, 'secondfile', `<MediaFile delivery="progressive" type="video/mp4" width="320" height="180"><![CDATA[${origin}/missing.mp4]]></MediaFile><MediaFile delivery="progressive" type="video/mp4" width="1280" height="720"><![CDATA[${origin}/test/media/ad.mp4]]></MediaFile>`);
    case 'buffet':
      return document(wrapper(origin, 'deadend', origin + '/vast/empty') + wrapper(origin, 'alive', origin + '/vast/inline'));
    case 'vpaid':
      return inline(origin, 'vpaid', `<MediaFile delivery="progressive" type="application/javascript" apiFramework="VPAID" width="640" height="360"><![CDATA[${origin}/test/vpaid-mock.js]]></MediaFile>`);
    case 'vpaiderror':
      return inline(origin, 'vpaiderror', `<MediaFile delivery="progressive" type="application/javascript" apiFramework="VPAID" width="640" height="360"><![CDATA[${origin}/test/vpaid-mock.js?fail=1]]></MediaFile>`);
    case 'google':
      return document(wrapper(origin, 'aniview', 'https://pubads.g.doubleclick.net/gampad/ads?iu=/1/test&correlator='));
    case 'googleempty':
      return document(wrapper(origin, 'aniviewempty', 'https://pubads.g.doubleclick.net/gampad/ads?iu=/1/nofill&correlator=') + wrapper(origin, 'afterGoogle', origin + '/vast/inline'));
    case 'loop':
      return document(wrapper(origin, 'loop', origin + '/vast/loop'));
    default:
      return null;
  }
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mp4': 'video/mp4' };

export function startServer(port, wildcardCors) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost:' + port);
    const origin = 'http://localhost:' + port;
    if (wildcardCors) {
      response.setHeader('Access-Control-Allow-Origin', '*');
    }
    if (url.pathname === '/px') {
      pixelHits.push(url.searchParams.get('e'));
      response.writeHead(200, { 'Content-Type': 'image/gif' });
      response.end(Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64'));
      return;
    }
    if (url.pathname.indexOf('/vast/') === 0) {
      const name = url.pathname.slice(6);
      if (name === 'http500') {
        response.writeHead(500);
        response.end('down');
        return;
      }
      if (name === 'nocontent') {
        response.writeHead(204);
        response.end();
        return;
      }
      if (name === 'slow') {
        return;
      }
      const body = vastFor(name, origin);
      response.writeHead(body ? 200 : 404, { 'Content-Type': 'application/xml' });
      response.end(body || '');
      return;
    }
    const file = path.join(root, path.normalize(url.pathname));
    if (file.indexOf(root) !== 0 || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      response.writeHead(404);
      response.end();
      return;
    }
    const data = fs.readFileSync(file);
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || '');
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (range) {
      const from = Number(range[1]);
      const to = range[2] ? Number(range[2]) : data.length - 1;
      response.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${from}-${to}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1 });
      response.end(data.subarray(from, to + 1));
    } else {
      response.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': data.length });
      response.end(data);
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

export { pixelHits };
