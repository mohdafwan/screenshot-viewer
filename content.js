(() => {
  if (window.__mobbinScreenshotViewerLoaded) {
    return;
  }
  window.__mobbinScreenshotViewerLoaded = true;

  const MAX_GATED_EDGE = 640;
  const GATED_QUALITY = 0.68;
  const GATED_CACHE_LIMIT = 150;

  let isScrolling = false;
  let scrollTimer = null;
  const collectedMap = new Map();
  const gatedSnapshots = new Map();
  let options = { includeGated: true };

  function pickBestSrc(img) {
    const srcset = img.getAttribute('srcset');
    if (srcset) {
      const candidates = srcset
        .split(',')
        .map((part) => {
          const [url, descriptor] = part.trim().split(/\s+/);
          const weight = descriptor ? parseFloat(descriptor) || 0 : 0;
          return { url, weight };
        })
        .filter((c) => c.url && c.url.startsWith('http'));

      if (candidates.length > 0) {
        candidates.sort((a, b) => b.weight - a.weight);
        return candidates[0].url;
      }
    }
    return img.currentSrc || img.src || '';
  }

  function parseBlurRadius(value) {
    if (!value || value === 'none') return 0;
    const match = /blur\(([\d.]+)px\)/.exec(value);
    return match ? parseFloat(match[1]) : 0;
  }

  function parseTint(cssColor) {
    if (!cssColor || cssColor === 'transparent') return null;

    let match = /rgba?\(([^)]+)\)/i.exec(cssColor);
    if (match) {
      const parts = match[1].split(/[,/\s]+/).filter(Boolean).map(Number);
      if (parts.length >= 3 && parts.every((n) => !Number.isNaN(n))) {
        return {
          r: parts[0],
          g: parts[1],
          b: parts[2],
          a: parts.length > 3 ? parts[3] : 1
        };
      }
    }

    match = /color\(srgb\s+([^)]+)\)/i.exec(cssColor);
    if (match) {
      const parts = match[1].split(/[/\s]+/).filter(Boolean).map(Number);
      if (parts.length >= 3 && parts.every((n) => !Number.isNaN(n))) {
        return {
          r: Math.round(parts[0] * 255),
          g: Math.round(parts[1] * 255),
          b: Math.round(parts[2] * 255),
          a: parts.length > 3 ? parts[3] : 1
        };
      }
    }

    return null;
  }

  // A screen is "gated" when the page paints a blur over it instead of showing
  // the screenshots the account is allowed to see.
  function findGatedContext(img) {
    let current = img;
    for (let depth = 0; depth < 8 && current && current !== document.body; depth += 1) {
      const style = window.getComputedStyle(current);
      const radius = parseBlurRadius(style.filter);
      if (radius >= 2) {
        return { radius, tint: null };
      }
      current = current.parentElement;
    }

    const imgRect = img.getBoundingClientRect();
    current = img;
    for (let depth = 0; depth < 4 && current && current !== document.body; depth += 1) {
      const parent = current.parentElement;
      if (!parent) break;

      for (const sibling of parent.children) {
        if (sibling === current || sibling.contains(img)) continue;

        const style = window.getComputedStyle(sibling);
        const radius = parseBlurRadius(style.backdropFilter || style.webkitBackdropFilter);
        if (radius < 2) continue;

        const rect = sibling.getBoundingClientRect();
        if (rect.width < 8 || rect.height < 8) continue;

        const overlaps =
          rect.left < imgRect.right &&
          rect.right > imgRect.left &&
          rect.top < imgRect.bottom &&
          rect.bottom > imgRect.top;
        if (overlaps) {
          return { radius, tint: parseTint(style.backgroundColor) };
        }
      }

      current = parent;
    }

    // Paywall overlays that blur the whole viewport sit too far up the tree to
    // reach from the image, so probe what is actually painted over its centre.
    return findOverlayAtPoint(img);
  }

  function findOverlayAtPoint(img) {
    if (typeof document.elementsFromPoint !== 'function') return null;

    const rect = img.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return null;

    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return null;

    const stack = document.elementsFromPoint(x, y) || [];
    for (const el of stack) {
      if (el === img || el.contains(img)) continue;

      const style = window.getComputedStyle(el);
      const radius = parseBlurRadius(style.backdropFilter || style.webkitBackdropFilter);
      if (radius >= 2) {
        return { radius, tint: parseTint(style.backgroundColor) };
      }
    }

    return null;
  }

  // Paint the tile the way the site paints it: blurred image + translucent tint,
  // at a size that keeps the payload small. Returns null when pixels cannot be
  // read (image not painted yet, or a non-CORS image would taint the canvas).
  function captureGatedSnapshot(img, gate) {
    if (!img.complete || !img.naturalWidth || !img.naturalHeight) {
      return null;
    }

    try {
      const naturalWidth = img.naturalWidth;
      const naturalHeight = img.naturalHeight;
      const scale = Math.min(1, MAX_GATED_EDGE / Math.max(naturalWidth, naturalHeight));
      const width = Math.max(1, Math.round(naturalWidth * scale));
      const height = Math.max(1, Math.round(naturalHeight * scale));
      const radius = Math.max(1, gate.radius * scale);

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // Draw the tile 1:1 (no zoom/crop) and blur in place. The outermost few
      // pixels soften against the tint below, which is how a backdrop blur looks
      // where the tile meets the page.
      ctx.imageSmoothingQuality = 'high';
      ctx.filter = `blur(${radius}px)`;
      ctx.drawImage(img, 0, 0, width, height);
      ctx.filter = 'none';

      if (gate.tint && gate.tint.a > 0) {
        ctx.fillStyle = `rgba(${gate.tint.r}, ${gate.tint.g}, ${gate.tint.b}, ${gate.tint.a})`;
        ctx.fillRect(0, 0, width, height);
      }

      return canvas.toDataURL('image/webp', GATED_QUALITY);
    } catch {
      return null;
    }
  }

  function isLikelyScreenshot(img) {
    const src = pickBestSrc(img);
    if (!src || !src.startsWith('http')) return false;
    if (src.startsWith('data:image/svg')) return false;
    if (img.closest('header, nav, footer')) return false;

    const rect = img.getBoundingClientRect();
    const natW = img.naturalWidth || 0;
    const natH = img.naturalHeight || 0;

    // Skip small UI icons, badges, or avatars
    if (rect.width < 110 && rect.height < 110) return false;
    if (natW > 0 && natH > 0 && natW < 120 && natH < 120) return false;

    return true;
  }

  function normalizeKey(url) {
    try {
      // Keep the query string: Mobbin's CDN puts the actual file identity in
      // `?enc=...`, with the same path for every screenshot. Dropping it would
      // collapse all screens into a single entry.
      const u = new URL(url);
      u.hash = '';
      return u.href;
    } catch {
      return url;
    }
  }

  function scanDomIntoMap() {
    const imgs = document.querySelectorAll('img');
    for (const img of imgs) {
      if (!isLikelyScreenshot(img)) continue;

      const src = pickBestSrc(img);
      const key = normalizeKey(src);
      const rect = img.getBoundingClientRect();

      const gate = findGatedContext(img);
      if (gate) {
        if (!options.includeGated) continue;

        let snapshot = gatedSnapshots.get(key);
        if (!snapshot) {
          snapshot = captureGatedSnapshot(img, gate);
          // Not painted yet: leave it out, the next scan will retry.
          if (!snapshot) continue;
          if (gatedSnapshots.size >= GATED_CACHE_LIMIT) {
            gatedSnapshots.delete(gatedSnapshots.keys().next().value);
          }
          gatedSnapshots.set(key, snapshot);
        }

        collectedMap.set(key, {
          url: snapshot,
          gated: true,
          alt: (img.alt || '').trim() || 'Gated screen',
          width: img.naturalWidth || Math.round(rect.width),
          height: img.naturalHeight || Math.round(rect.height),
          pageTitle: document.title,
          pageUrl: window.location.href
        });
        continue;
      }

      collectedMap.set(key, {
        url: src,
        gated: false,
        alt: (img.alt || '').trim() || 'App Screenshot',
        width: img.naturalWidth || Math.round(rect.width),
        height: img.naturalHeight || Math.round(rect.height),
        pageTitle: document.title,
        pageUrl: window.location.href
      });
    }
    return Array.from(collectedMap.values());
  }

  function pruneGatedEntries() {
    for (const [key, entry] of collectedMap) {
      if (entry.gated) collectedMap.delete(key);
    }
  }

  function stopAutoScroll(reason = 'stopped') {
    isScrolling = false;
    if (scrollTimer) {
      clearTimeout(scrollTimer);
      scrollTimer = null;
    }
    const items = scanDomIntoMap();
    chrome.runtime.sendMessage({
      type: 'SCROLL_DONE',
      reason,
      items
    }).catch(() => {});
  }

  function startAutoScroll() {
    if (isScrolling) return;
    isScrolling = true;
    let atBottomCount = 0;

    const step = () => {
      if (!isScrolling) return;

      const items = scanDomIntoMap();
      chrome.runtime.sendMessage({
        type: 'SCROLL_PROGRESS',
        count: items.length,
        items
      }).catch(() => {});

      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (window.scrollY >= maxScroll - 10) {
        atBottomCount += 1;
        if (atBottomCount >= 3) {
          stopAutoScroll('completed');
          return;
        }
      } else {
        atBottomCount = 0;
        window.scrollBy({
          top: Math.max(300, Math.floor(window.innerHeight * 0.75)),
          behavior: 'smooth'
        });
      }

      scrollTimer = setTimeout(step, 700);
    };

    step();
  }

  chrome.storage?.local
    ?.get('mobbinIncludeGated')
    .then((data) => {
      if (data && data.mobbinIncludeGated === false) {
        options = { ...options, includeGated: false };
      }
    })
    .catch(() => {});

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'SCAN_SCREENSHOTS') {
      const items = scanDomIntoMap();
      sendResponse({ ok: true, items, isScrolling, options });
      return true;
    }

    if (message?.type === 'CLEAR_AND_SCAN') {
      collectedMap.clear();
      const items = scanDomIntoMap();
      sendResponse({ ok: true, items, isScrolling, options });
      return true;
    }

    if (message?.type === 'SET_OPTIONS') {
      options = { ...options, ...(message.options || {}) };
      if (!options.includeGated) pruneGatedEntries();
      sendResponse({ ok: true, options });
      return true;
    }

    if (message?.type === 'START_AUTO_SCROLL') {
      startAutoScroll();
      sendResponse({ ok: true, isScrolling: true });
      return true;
    }

    if (message?.type === 'STOP_AUTO_SCROLL') {
      stopAutoScroll('user_stopped');
      sendResponse({ ok: true, isScrolling: false });
      return true;
    }

    return false;
  });
})();
