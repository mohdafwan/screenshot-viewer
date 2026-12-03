// Logic-level test for content.js: builds a mock DOM that mirrors the Mobbin
// gated markup (overlay sibling with backdrop-filter) and asserts the collector
// produces blurred captures for gated tiles and plain URLs for open ones.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../content.js', import.meta.url), 'utf8');

class FakeEl {
  constructor(tag, props = {}) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.attrs = {};
    this.computed = {
      filter: 'none',
      backdropFilter: 'none',
      webkitBackdropFilter: 'none',
      backgroundColor: 'rgba(0, 0, 0, 0)'
    };
    this.rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    this.naturalWidth = 0;
    this.naturalHeight = 0;
    this.complete = false;
    this.currentSrc = '';
    this.src = '';
    this.alt = '';
    Object.assign(this, props);
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentElement;
    }
    return false;
  }

  closest(selector) {
    const tags = selector.split(',').map((part) => part.trim().toLowerCase());
    let current = this;
    while (current) {
      if (tags.includes(current.tagName.toLowerCase())) return current;
      current = current.parentElement;
    }
    return null;
  }

  getBoundingClientRect() {
    return this.rect;
  }
}

class FakeCanvas {
  constructor() {
    this.width = 0;
    this.height = 0;
    this.filter = 'none';
    this.fillStyle = '';
    this.imageSmoothingQuality = 'low';
    this.taint = false;
    this.fills = [];
    this.draws = [];
  }

  getContext() {
    const self = this;
    return {
      get filter() { return self.filter; },
      set filter(value) { self.filter = value; },
      get fillStyle() { return self.fillStyle; },
      set fillStyle(value) { self.fillStyle = value; },
      set imageSmoothingQuality(value) { self.imageSmoothingQuality = value; },
      drawImage(...args) {
        self.draws.push({ filter: self.filter, args });
      },
      fillRect(...args) {
        self.fills.push({ fillStyle: self.fillStyle, args });
      }
    };
  }

  toDataURL(type, quality) {
    this.type = type;
    this.quality = quality;
    if (this.taint) {
      throw new Error('SecurityError: tainted canvas');
    }
    return `data:${type};base64,FAKE_${this.width}x${this.height}_q${quality}`;
  }
}

function makeImage({ src, alt, x = 0, y = 0, width = 300, height = 650, natural = [320, 690] }) {
  const img = new FakeEl('img', {
    complete: true,
    currentSrc: src,
    naturalWidth: natural[0],
    naturalHeight: natural[1],
    alt
  });
  img.rect = { left: x, top: y, right: x + width, bottom: y + height, width, height };
  return img;
}

function makeGate({ x = 0, y = 0, width = 300, height = 650 } = {}) {
  const gate = new FakeEl('div');
  gate.computed.backdropFilter = 'blur(10px)';
  gate.computed.backgroundColor = 'rgba(255, 255, 255, 0.4)';
  gate.rect = { left: x, top: y, right: x + width, bottom: y + height, width, height };
  return gate;
}

function createEnv(build) {
  const body = new FakeEl('body');
  const canvases = [];
  const listeners = [];

  const document = {
    title: 'Mobbin test',
    body,
    querySelectorAll(selector) {
      if (selector !== 'img') return [];
      const found = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.tagName === 'IMG') found.push(child);
          walk(child);
        }
      };
      walk(body);
      return found;
    },
    createElement(tag) {
      if (tag === 'canvas') {
        const canvas = new FakeCanvas();
        canvas.taint = Boolean(document.taintNextCanvas);
        canvases.push(canvas);
        return canvas;
      }
      return new FakeEl(tag);
    }
  };

  const window = {
    location: { href: 'https://mobbin.com/apps/future-pro/ios' },
    innerWidth: 1200,
    innerHeight: 900,
    getComputedStyle: (el) => el.computed
  };

  const chrome = {
    runtime: {
      onMessage: { addListener: (fn) => listeners.push(fn) },
      sendMessage: () => Promise.resolve()
    },
    storage: { local: { get: () => Promise.resolve({}) } }
  };

  const context = vm.createContext({
    window,
    document,
    chrome,
    console,
    setTimeout,
    clearTimeout,
    URL,
    Math,
    Number,
    String,
    Object,
    Array,
    Promise,
    parseFloat,
    RegExp
  });

  build({ body, makeImage, makeGate, document });
  vm.runInContext(source, context, { filename: 'content.js' });

  const send = (message) =>
    new Promise((resolve) => {
      const handler = listeners[0];
      handler(message, {}, resolve);
    });

  return { send, canvases, document, body, window };
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  if (!condition) console.log(`FAIL ${name} ${detail}`);
}

// --- Scenario 1: single gated tile, group overlay, and two open tiles ---
{
  const env = createEnv(({ body, makeImage, makeGate }) => {
    const header = new FakeEl('header');
    body.appendChild(header);
    header.appendChild(makeImage({ src: 'https://cdn.example/logo.png', alt: 'Logo' }));

    const frame1 = body.appendChild(new FakeEl('div'));
    frame1.appendChild(makeImage({ src: 'https://cdn.example/gated-1.webp', alt: 'Gated one' }));
    frame1.appendChild(makeGate());

    const group = body.appendChild(new FakeEl('div'));
    const frameA = group.appendChild(new FakeEl('div'));
    frameA.appendChild(makeImage({ src: 'https://cdn.example/gated-2.webp', alt: 'Group A' }));
    const frameB = group.appendChild(new FakeEl('div'));
    frameB.appendChild(
      makeImage({ src: 'https://cdn.example/gated-3.webp', alt: 'Group B', x: 330, width: 300 })
    );
    group.appendChild(makeGate({ width: 700 }));

    const openFrame = body.appendChild(new FakeEl('div'));
    openFrame.appendChild(makeImage({ src: 'https://cdn.example/open-1.webp', alt: 'Open one', y: 700 }));
    openFrame.appendChild(
      makeImage({ src: 'https://cdn.example/open-2.webp', alt: 'Open two', y: 1500 })
    );
  });

  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  const gated = items.filter((item) => item.gated);
  const open = items.filter((item) => !item.gated);

  check('scenario1 total items', items.length === 5, `got ${items.length}: ${items.map((i) => i.alt)}`);
  check('scenario1 gated count', gated.length === 3, `got ${gated.length}`);
  check('scenario1 open count', open.length === 2, `got ${open.length}`);
  check(
    'scenario1 gated url is a blurred capture',
    gated.every((item) => String(item.url).startsWith('data:image/webp;base64,')),
    gated.map((i) => String(i.url).slice(0, 30)).join(' | ')
  );
  check(
    'scenario1 gated never stores the CDN url',
    gated.every((item) => !JSON.stringify(item).includes('cdn.example/gated')),
    JSON.stringify(gated[0])
  );
  check(
    'scenario1 open keeps CDN url',
    open.every((item) => String(item.url).startsWith('https://cdn.example/open')),
    open.map((i) => i.url).join(' | ')
  );
  check(
    'scenario1 captures at 640px max edge',
    gated.every((item) => item.width === 320 && item.height === 690) &&
      env.canvases.every((canvas) => canvas.height === 640),
    env.canvases.map((c) => `${c.width}x${c.height}`).join(' | ')
  );
  check(
    'scenario1 blur radius scaled from 10px',
    env.canvases.every((canvas) => {
      const first = canvas.draws[0];
      const radius = parseFloat(/blur\(([\d.]+)px\)/.exec(first.filter)?.[1] ?? '0');
      return radius > 9 && radius < 9.5;
    }),
    env.canvases.map((c) => c.draws[0]?.filter).join(' | ')
  );
  check(
    'scenario1 tint applied after blur',
    env.canvases.every((canvas) => {
      const fill = canvas.fills[0];
      return fill && fill.fillStyle === 'rgba(255, 255, 255, 0.4)';
    }),
    env.canvases.map((c) => c.fills[0]?.fillStyle).join(' | ')
  );

  // Re-scan must be idempotent and not re-rasterize.
  const before = env.canvases.length;
  await env.send({ type: 'SCAN_SCREENSHOTS' });
  check('scenario1 second scan reuses snapshots', env.canvases.length === before, `${env.canvases.length} vs ${before}`);
}

// --- Scenario 2: identity is the full URL, including the query string ---
{
  const env = createEnv(({ body, makeImage }) => {
    body.appendChild(makeImage({ src: 'https://cdn.example/exact.webp?enc=1.same', alt: 'Same A' }));
    body.appendChild(makeImage({ src: 'https://cdn.example/exact.webp?enc=1.same', alt: 'Same B', y: 700 }));
  });
  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  check('scenario2 identical URLs dedupe', items.length === 1, `got ${items.length}`);
}

// --- Scenario 2b: Mobbin CDN keeps identity in ?enc=, same path for all files ---
{
  const env = createEnv(({ body, makeImage }) => {
    body.appendChild(
      makeImage({ src: 'https://bytescale.example/FW/image/prod/file.webp?enc=1.aaa', alt: 'Screen A' })
    );
    body.appendChild(
      makeImage({ src: 'https://bytescale.example/FW/image/prod/file.webp?enc=1.bbb', alt: 'Screen B', y: 700 })
    );
    body.appendChild(
      makeImage({ src: 'https://bytescale.example/FW/image/prod/file.webp?enc=1.ccc', alt: 'Screen C', y: 1400 })
    );
  });
  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  check('scenario2b distinct enc params stay distinct', items.length === 3, `got ${items.length}`);
}

// --- Scenario 3: opt out of gated screens ---
{
  const env = createEnv(({ body, makeImage, makeGate }) => {
    const frame = body.appendChild(new FakeEl('div'));
    frame.appendChild(makeImage({ src: 'https://cdn.example/gated.webp', alt: 'Gated' }));
    frame.appendChild(makeGate());
    body.appendChild(makeImage({ src: 'https://cdn.example/open.webp', alt: 'Open', y: 700 }));
  });
  await env.send({ type: 'SET_OPTIONS', options: { includeGated: false } });
  const { items } = await env.send({ type: 'CLEAR_AND_SCAN' });
  check('scenario3 gated excluded', items.length === 1 && !items[0].gated, JSON.stringify(items.map((i) => i.alt)));
}

// --- Scenario 4: unreadable pixels must not crash the scan ---
{
  const env = createEnv(({ body, makeImage, makeGate, document }) => {
    const frame = body.appendChild(new FakeEl('div'));
    frame.appendChild(makeImage({ src: 'https://cdn.example/tainted.webp', alt: 'Tainted' }));
    frame.appendChild(makeGate());
    body.appendChild(makeImage({ src: 'https://cdn.example/clean.webp', alt: 'Clean', y: 700 }));
    document.taintNextCanvas = true;
  });
  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  check('scenario4 tainted capture skipped', items.length === 1 && items[0].alt === 'Clean', JSON.stringify(items.map((i) => i.alt)));
}

// --- Scenario 5: header images are ignored ---
{
  const env = createEnv(({ body, makeImage }) => {
    const header = body.appendChild(new FakeEl('header'));
    header.appendChild(makeImage({ src: 'https://cdn.example/hero.webp', alt: 'Hero' }));
  });
  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  check('scenario5 header ignored', items.length === 0, `got ${items.length}`);
}

// --- Scenario 6: viewport-wide paywall overlay, found only by hit testing ---
{
  const env = createEnv(({ body, makeImage, makeGate, document }) => {
    const img = makeImage({ src: 'https://cdn.example/page-gated.webp', alt: 'Page gated' });
    body.appendChild(img);
    document.elementsFromPoint = () => [makeGate(), img];
  });
  const { items } = await env.send({ type: 'SCAN_SCREENSHOTS' });
  check(
    'scenario6 page-level overlay detected',
    items.length === 1 && items[0].gated === true,
    JSON.stringify(items)
  );
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
