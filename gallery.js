const galleryGrid = document.getElementById('galleryGrid');
const emptyState = document.getElementById('emptyState');
const totalBadge = document.getElementById('totalBadge');
const sourceLink = document.getElementById('sourceLink');
const searchInput = document.getElementById('searchInput');
const colSelect = document.getElementById('colSelect');

const lightbox = document.getElementById('lightbox');
const lbImage = document.getElementById('lbImage');
const lbCaption = document.getElementById('lbCaption');
const lbCopy = document.getElementById('lbCopy');
const lbDownload = document.getElementById('lbDownload');
const lbOriginal = document.getElementById('lbOriginal');
const lbClose = document.getElementById('lbClose');
const lbPrev = document.getElementById('lbPrev');
const lbNext = document.getElementById('lbNext');

let allItems = [];
let filteredItems = [];
let activeIndex = -1;

function downloadImage(item, index) {
  const url = item.url;
  const isGated = Boolean(item.gated);
  const filename = isGated
    ? `mobbin-gated-${index + 1}.webp`
    : `mobbin-screen-${index + 1}.png`;

  // Data URLs (blurred gated captures) go through a plain anchor: reliable in
  // every Chromium build and avoids re-encoding through the downloads API.
  if (!isGated && chrome?.downloads?.download) {
    chrome.downloads.download({ url, filename, saveAs: false });
    return;
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.target = '_blank';
  a.click();
}

function openLightbox(index) {
  if (index < 0 || index >= filteredItems.length) return;
  activeIndex = index;
  const item = filteredItems[index];
  lbImage.src = item.url;
  lbImage.alt = item.alt;
  lbCaption.textContent = item.gated
    ? `${index + 1} / ${filteredItems.length} — ${item.alt} · gated (blurred capture)`
    : `${index + 1} / ${filteredItems.length} — ${item.alt}`;

  // A gated entry only ever holds the blurred capture, so there is no original
  // URL to expose.
  lbCopy.hidden = item.gated;
  lbOriginal.hidden = item.gated;
  if (!item.gated) lbOriginal.href = item.url;

  lightbox.hidden = false;
}

function closeLightbox() {
  lightbox.hidden = true;
  activeIndex = -1;
}

function renderGrid() {
  const query = searchInput.value.trim().toLowerCase();
  filteredItems = query
    ? allItems.filter((item) => (item.alt || '').toLowerCase().includes(query))
    : allItems;

  const gatedCount = filteredItems.filter((item) => item.gated).length;
  totalBadge.textContent =
    `${filteredItems.length} screen${filteredItems.length === 1 ? '' : 's'}` +
    (gatedCount > 0 ? ` · ${gatedCount} gated` : '');
  galleryGrid.innerHTML = '';

  if (filteredItems.length === 0) {
    emptyState.hidden = false;
    return;
  }
  emptyState.hidden = true;

  const fragment = document.createDocumentFragment();
  filteredItems.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'card';

    const wrap = document.createElement('div');
    wrap.className = 'card-img-wrap';
    wrap.addEventListener('click', () => openLightbox(index));

    const img = document.createElement('img');
    img.src = item.url;
    img.alt = item.alt || `Screenshot ${index + 1}`;
    img.loading = 'lazy';
    wrap.appendChild(img);

    if (item.gated) {
      const gatedBadge = document.createElement('span');
      gatedBadge.className = 'card-gated';
      gatedBadge.textContent = 'GATED';
      wrap.appendChild(gatedBadge);
    }

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const title = document.createElement('span');
    title.className = 'card-title';
    const label = item.alt || '';
    title.textContent = item.gated
      ? `#${index + 1} ${label} · gated`
      : `#${index + 1} ${label}`;

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const dlBtn = document.createElement('button');
    dlBtn.className = 'icon-btn';
    dlBtn.textContent = item.gated ? 'Save blurred' : 'Save';
    dlBtn.addEventListener('click', () => downloadImage(item, index));

    actions.appendChild(dlBtn);
    meta.appendChild(title);
    meta.appendChild(actions);

    card.appendChild(wrap);
    card.appendChild(meta);
    fragment.appendChild(card);
  });

  galleryGrid.appendChild(fragment);
}

colSelect.addEventListener('change', () => {
  galleryGrid.className = `gallery-grid cols-${colSelect.value}`;
});

searchInput.addEventListener('input', renderGrid);

lbClose.addEventListener('click', closeLightbox);
lightbox.addEventListener('click', (e) => {
  if (e.target === lightbox) closeLightbox();
});
lbPrev.addEventListener('click', () => {
  if (activeIndex > 0) openLightbox(activeIndex - 1);
});
lbNext.addEventListener('click', () => {
  if (activeIndex < filteredItems.length - 1) openLightbox(activeIndex + 1);
});

lbCopy.addEventListener('click', async () => {
  if (activeIndex < 0) return;
  await navigator.clipboard.writeText(filteredItems[activeIndex].url);
  lbCopy.textContent = 'Copied!';
  setTimeout(() => { lbCopy.textContent = 'Copy URL'; }, 1200);
});

lbDownload.addEventListener('click', () => {
  if (activeIndex < 0) return;
  downloadImage(filteredItems[activeIndex], activeIndex);
});

document.addEventListener('keydown', (e) => {
  if (lightbox.hidden) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft' && activeIndex > 0) openLightbox(activeIndex - 1);
  if (e.key === 'ArrowRight' && activeIndex < filteredItems.length - 1) openLightbox(activeIndex + 1);
});

(async function init() {
  const data = await chrome.storage.local.get(['mobbinScreenshots', 'mobbinStartIndex']);
  allItems = data.mobbinScreenshots || [];
  if (allItems[0]?.pageUrl) {
    sourceLink.href = allItems[0].pageUrl;
    sourceLink.hidden = false;
  }
  renderGrid();
  if (typeof data.mobbinStartIndex === 'number' && data.mobbinStartIndex > 0) {
    openLightbox(data.mobbinStartIndex);
    chrome.storage.local.remove('mobbinStartIndex');
  }
})();
