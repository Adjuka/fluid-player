const STYLE_ID = 'ajp-style';
const STYLE = [
  '.ajp{position:relative;width:100%;background:#000;overflow:hidden;font:12px/1 system-ui,-apple-system,Segoe UI,sans-serif;color:#fff;text-align:left}',
  '.ajp:before{content:"";display:block;padding-top:56.25%}',
  '.ajp-collapsed{display:none}',
  '.ajp>video,.ajp-slot,.ajp-click{position:absolute;top:0;left:0;width:100%;height:100%;border:0}',
  '.ajp>video{object-fit:contain;background:#000}',
  '.ajp-slot{z-index:1}',
  '.ajp-click{z-index:2;cursor:pointer}',
  '.ajp-corner{position:fixed;right:12px;bottom:12px;width:400px;max-width:calc(100vw - 24px);z-index:2147483000;border-radius:8px;box-shadow:0 6px 24px rgba(0,0,0,.45)}',
  '.ajp-button{position:absolute;z-index:3;margin:0;border:0;border-radius:4px;background:rgba(0,0,0,.65);color:#fff;font:inherit;padding:8px 10px;cursor:pointer}',
  '.ajp-mute{left:8px;top:8px}',
  '.ajp-close{right:8px;top:8px}',
  '.ajp-skip{right:8px;bottom:8px}',
  '.ajp-label{left:8px;bottom:8px;cursor:default}',
  '.ajp [hidden]{display:none}',
].join('');

function injectStyle() {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE;
    document.head.appendChild(style);
  }
}

function element(tag, className, parent) {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

function button(className, parent, onPress) {
  const node = element('button', 'ajp-button ' + className, parent);
  node.type = 'button';
  node.hidden = true;
  node.addEventListener('click', (event) => {
    event.stopPropagation();
    onPress();
  });
  return node;
}

function countdown(seconds) {
  const whole = Math.max(0, Math.ceil(seconds));
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

/** The box an ad plays in: the video, the layer ad scripts draw into, and the player's own buttons. */
export class Stage {
  constructor(container, config, handlers) {
    injectStyle();
    this.config = config;
    this.handlers = handlers;
    this.root = element('div', 'ajp' + (config.layout === 'corner' ? ' ajp-corner' : ''), container);
    this.video = element('video', '', this.root);
    this.video.playsInline = true;
    this.video.setAttribute('playsinline', '');
    this.video.setAttribute('webkit-playsinline', '');
    this.video.preload = 'auto';
    this.slot = element('div', 'ajp-slot', this.root);
    this.clickLayer = element('div', 'ajp-click', this.root);
    this.clickLayer.hidden = true;
    this.clickLayer.addEventListener('click', () => this.handlers.click());
    this.muteButton = button('ajp-mute', this.root, () => this.handlers.toggleMute());
    this.closeButton = button('ajp-close', this.root, () => this.handlers.close());
    this.closeButton.textContent = config.labels.close;
    this.skipButton = button('ajp-skip', this.root, () => this.handlers.skip());
    this.label = element('div', 'ajp-button ajp-label', this.root);
    this.label.hidden = true;
    this.resizeListeners = [];
    if (window.ResizeObserver) {
      this.resizeObserver = new ResizeObserver(() => this.resizeListeners.forEach((listener) => listener(this.size())));
      this.resizeObserver.observe(this.root);
    }
    this.showAd(false);
  }

  size() {
    return { width: this.root.offsetWidth || 640, height: this.root.offsetHeight || 360 };
  }

  onResize(listener) {
    this.resizeListeners.push(listener);
    return () => this.resizeListeners.splice(this.resizeListeners.indexOf(listener), 1);
  }

  /** The box keeps its place between ads unless the page asked for it to collapse. */
  showAd(isShowing) {
    this.root.classList.toggle('ajp-collapsed', !isShowing && this.config.collapseWhenEmpty);
    this.muteButton.hidden = !isShowing;
    this.closeButton.hidden = !isShowing || !this.config.closable;
    if (!isShowing) {
      this.clickLayer.hidden = true;
      this.skipButton.hidden = true;
      this.label.hidden = true;
    }
  }

  setMuted(isMuted) {
    this.muteButton.textContent = isMuted ? this.config.labels.unmute : this.config.labels.mute;
  }

  showOwnControls(clickable) {
    this.clickLayer.hidden = !clickable;
    this.label.hidden = false;
    this.label.textContent = this.config.labels.ad;
  }

  showProgress(currentSeconds, durationSeconds, skippableAtSeconds) {
    const remaining = durationSeconds ? ' · ' + countdown(durationSeconds - currentSeconds) : '';
    this.label.textContent = this.config.labels.ad + remaining;
    if (skippableAtSeconds === null) {
      return;
    }
    this.skipButton.hidden = false;
    const canSkip = currentSeconds >= skippableAtSeconds;
    this.skipButton.disabled = !canSkip;
    this.skipButton.textContent = canSkip
      ? this.config.labels.skip
      : this.config.labels.skipIn.replace('%s', Math.ceil(skippableAtSeconds - currentSeconds));
  }

  resetVideo() {
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    while (this.slot.firstChild) {
      this.slot.removeChild(this.slot.firstChild);
    }
  }

  destroy() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.root.parentNode) {
      this.root.parentNode.removeChild(this.root);
    }
  }
}
