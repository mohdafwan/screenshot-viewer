const scanBtn = document.getElementById('scanBtn');
const scrollBtn = document.getElementById('scrollBtn');
const galleryBtn = document.getElementById('galleryBtn');
const gatedToggle = document.getElementById('gatedToggle');
const statusText = document.getElementById('statusText');
const countBadge = document.getElementById('countBadge');
const previewGrid = document.getElementById('previewGrid');

let currentTabId = null;
let currentItems = [];
let isScrolling = false;

function setStatus(text) {
  statusText.textContent = text;
}

function gatedSummary(items) {
  const gated = items.filter((item) => item.gated).length;
  return gated > 0 ? ` · ${gated} gated` : '';
}

function updateScrollButton(scrolling) {
  isScrolling = scrolling;
  scrollBtn.textContent = scrolling ? 'Stop Scroll' : 'Auto-Scroll';
  scrollBtn.classList.toggle('scrolling', scrolling);
}

function renderPreview(items) {
  currentItems = items || [];
  countBadge.textContent = String(currentItems.length);
  galleryBtn.disabled = currentItems.length === 0;

  if (currentItems.length === 0) {
    previewGrid.innerHTML = `
      <div class="empty-state">
        No screenshots found yet. Scroll the page or click <strong>Auto-Scroll</strong>.
      </div>
    `;
    return;
  }

  previewGrid.innerHTML = '';
  const fragment = document.createDocumentFragment();
  currentItems.slice(0, 60).forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'thumb';
    card.title = item.alt || `Screenshot ${index + 1}`;

    const img = document.createElement('img');
    img.src = item.url;
    img.loading = 'lazy';
    img.alt = item.alt || `Screenshot ${index + 1}`;

    const badge = document.createElement('span');
    badge.className = 'thumb-index';
    badge.textContent = String(index + 1);

    card.appendChild(img);
    card.appendChild(badge);

    if (item.gated) {
      const gatedBadge = document.createElement('span');
      gatedBadge.className = 'thumb-gated';
      gatedBadge.textContent = 'GATED';
      card.appendChild(gatedBadge);
    }

    card.addEventListener('click', () => openGallery(index));
    fragment.appendChild(card);
  });

  previewGrid.appendChild(fragment);
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js']
  });
}

async function syncOptions(tabId) {
  const { mobbinIncludeGated } = await chrome.storage.local.get('mobbinIncludeGated');
  const includeGated = mobbinIncludeGated !== false;
  gatedToggle.checked = includeGated;
  await chrome.tabs
    .sendMessage(tabId, { type: 'SET_OPTIONS', options: { includeGated } })
    .catch(() => {});
}

async function saveAndScan(type = 'SCAN_SCREENSHOTS') {
  if (!currentTabId) return;
  try {
    await ensureContentScript(currentTabId);
    await syncOptions(currentTabId);
    const res = await chrome.tabs.sendMessage(currentTabId, { type });
    if (res?.ok) {
      updateScrollButton(Boolean(res.isScrolling));
      renderPreview(res.items);
      await chrome.storage.local.set({ mobbinScreenshots: res.items });
      setStatus(
        `Found ${res.items.length} screenshot${res.items.length === 1 ? '' : 's'}${gatedSummary(res.items)}`
      );
    }
  } catch (err) {
    setStatus('Open a valid web page (e.g. mobbin.com)');
  }
}

async function openGallery(startIndex = 0) {
  if (currentItems.length === 0) return;
  await chrome.storage.local.set({
    mobbinScreenshots: currentItems,
    mobbinStartIndex: startIndex
  });
  chrome.tabs.create({ url: chrome.runtime.getURL('gallery.html') });
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'SCROLL_PROGRESS') {
    // Progress can fire every 700ms with large data URLs; keep it in memory and
    // let SCROLL_DONE / Scan View persist the final set.
    const items = message.items || [];
    renderPreview(items);
    setStatus(`Collecting... ${message.count || 0} found${gatedSummary(items)}`);
  } else if (message?.type === 'SCROLL_DONE') {
    const items = message.items || [];
    updateScrollButton(false);
    renderPreview(items);
    chrome.storage.local.set({ mobbinScreenshots: items });
    setStatus(
      message.reason === 'completed'
        ? `Finished! ${items.length} screenshots${gatedSummary(items)}`
        : `Stopped (${items.length} screenshots${gatedSummary(items)})`
    );
  }
});

scanBtn.addEventListener('click', () => saveAndScan('SCAN_SCREENSHOTS'));

gatedToggle.addEventListener('change', async () => {
  const includeGated = gatedToggle.checked;
  await chrome.storage.local.set({ mobbinIncludeGated: includeGated });
  await saveAndScan('CLEAR_AND_SCAN');
});

scrollBtn.addEventListener('click', async () => {
  if (!currentTabId) return;
  try {
    await ensureContentScript(currentTabId);
    await syncOptions(currentTabId);
    if (isScrolling) {
      await chrome.tabs.sendMessage(currentTabId, { type: 'STOP_AUTO_SCROLL' });
      updateScrollButton(false);
    } else {
      updateScrollButton(true);
      setStatus('Auto-scrolling to load screenshots...');
      await chrome.tabs.sendMessage(currentTabId, { type: 'START_AUTO_SCROLL' });
    }
  } catch {
    setStatus('Cannot scroll this page');
  }
});

galleryBtn.addEventListener('click', () => openGallery(0));

(async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { mobbinIncludeGated } = await chrome.storage.local.get('mobbinIncludeGated');
  gatedToggle.checked = mobbinIncludeGated !== false;

  if (!tab?.id || !tab.url || !tab.url.startsWith('http')) {
    setStatus('Navigate to a Mobbin page first');
    scanBtn.disabled = true;
    scrollBtn.disabled = true;
    gatedToggle.disabled = true;
    return;
  }
  currentTabId = tab.id;
  await saveAndScan('SCAN_SCREENSHOTS');
})();
