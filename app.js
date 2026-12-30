(() => {
  'use strict';

  const API_URL = 'https://script.google.com/macros/s/AKfycbxBeaJ7cqXLvgnADdU9gPD2CHPajrjCsSvBVaexAmw2gKe4EceeorekBeZ0clYBaK2V/exec';
  const STORAGE_USER = 'roboticsStoreUser';
  const STORAGE_CART = 'roboticsStoreCart';
  const STORAGE_PKG = 'roboticsStoreAppliedPackage';
  const STORAGE_CATALOG_CACHE = 'roboticsStoreCatalogCache_v1';
  const STORAGE_PENDING_PAYMENT = 'roboticsStorePendingPayment_v1';
  const STORAGE_LAST_REF = 'roboticsStoreLastOrderRef_v1';
  const STORAGE_BRANDING = 'roboticsStoreBranding_v1';
  const THEME_COLORS = {
    'slate-gold': '#0f172a',
    'daylight-cobalt': '#1d4ed8',
    'emerald-lab': '#047857',
    'ocean-dark': '#0b1929',
    'crimson-workshop': '#b91c1c',
    'graphite-amber': '#171717'
  };

  const $ = (id) => document.getElementById(id);

  let user = {};
  let products = [];
  let sellerInfo = {};
  let featuredProducts = [];
  let cart = {};
  let appliedPackage = null;
  let activeCategory = 'All';
  let activeSearchFilter = '';
  let orderReferenceNumber = '';
  let paymentTotalDue = 0;
  let pendingPayment = null; // { orderRef, totalFee }
  let paymentScreenshot = null;
  let isCartVisible = false;
  let featuredIntervals = [];
  let countdownInterval = null;
  let deferredInstall = null;
  let toastTimer = null;

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const s = String(url || '').trim();
    if (/^https?:\/\//i.test(s) || /^data:image\//i.test(s)) return s;
    return './icons/logo.webp';
  }

  function formatCurrency(amount) {
    return new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP'
    }).format(Number(amount) || 0);
  }

  function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
  }

  function showPage(id) {
    ['login-page', 'store-page', 'checkout-page'].forEach((pid) => {
      $(pid).classList.toggle('active', pid === id);
    });
    window.scrollTo(0, 0);
  }

  function showOverlay(id) {
    const el = $(id);
    if (el) el.classList.add('active');
  }

  function hideOverlay(id) {
    const el = $(id);
    if (el) el.classList.remove('active');
  }

  function updateOnlineBanner() {
    $('offline-banner').classList.toggle('hidden', navigator.onLine);
  }

  // --- API Client ---
  async function apiGetStoreData() {
    const res = await fetch(`${API_URL}?action=storeData`, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error((data && data.error) || 'Failed to load store data.');
    }
    return data;
  }

  async function apiPost(action, payload) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action }, payload)),
      redirect: 'follow'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error((data && data.error) || 'Server error.');
    }
    return data;
  }

  async function runWithRetry(fn, retries = 3) {
    for (let i = 0; i < retries; i++) {
      try {
        return await fn();
      } catch (err) {
        if (i === retries - 1) return null;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    return null;
  }

  // --- Order Reference ---
  function generateOrderReference() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let prefix = '';
    for (let i = 0; i < 3; i++) {
      prefix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    const ms = String(now.getMilliseconds()).padStart(3, '0');
    orderReferenceNumber = `${prefix}-${yy}${mm}${dd}-${hh}${min}-${ms}`;
  }

  // --- Storage ---
  function loadLocalState() {
    try {
      const savedUser = localStorage.getItem(STORAGE_USER);
      if (savedUser) {
        user = JSON.parse(savedUser);
        $('user-name').value = user.name || '';
        $('user-contact').value = user.contact || '';
        $('user-address').value = user.address || '';
        if (user.name) $('nav-forward-to-store').classList.remove('hidden');
      }
      const savedCart = localStorage.getItem(STORAGE_CART);
      if (savedCart) cart = JSON.parse(savedCart) || {};
      const savedPkg = localStorage.getItem(STORAGE_PKG);
      if (savedPkg) appliedPackage = JSON.parse(savedPkg);
      const savedPending = localStorage.getItem(STORAGE_PENDING_PAYMENT);
      if (savedPending) {
        pendingPayment = JSON.parse(savedPending);
        renderPendingBanner();
      }
    } catch (_) {}
  }

  function savePendingPayment(orderRef, totalFee) {
    pendingPayment = { orderRef, totalFee };
    try { localStorage.setItem(STORAGE_PENDING_PAYMENT, JSON.stringify(pendingPayment)); } catch (_) {}
    renderPendingBanner();
  }

  function clearPendingPayment() {
    pendingPayment = null;
    try { localStorage.removeItem(STORAGE_PENDING_PAYMENT); } catch (_) {}
    renderPendingBanner();
  }

  function renderPendingBanner() {
    const el = $('pending-payment-banner');
    if (!el) return;
    if (pendingPayment && pendingPayment.orderRef) {
      $('pending-banner-ref').textContent = pendingPayment.orderRef;
      $('pending-banner-total').textContent = formatCurrency(pendingPayment.totalFee || 0);
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function copyText(val, label) {
    const s = String(val || '').trim();
    if (!s) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(() => showToast(`${label} copied`)).catch(() => fallbackCopy(s, label));
    } else {
      fallbackCopy(s, label);
    }
  }

  function fallbackCopy(s, label) {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast(`${label} copied`); } catch (_) {}
    ta.remove();
  }

  function compressImageToBase64(file, maxDim = 1200, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.onload = (ev) => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image.'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({ base64Data: dataUrl.split(',')[1], fileType: 'image/jpeg' });
        };
        img.src = ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderCategoryBar() {
    const bar = $('category-bar');
    if (!bar) return;
    const cats = [...new Set(products.map((p) => String(p.category || '').trim()).filter(Boolean))].sort();
    if (cats.length === 0) {
      bar.classList.add('hidden');
      activeCategory = 'All';
      return;
    }
    if (activeCategory !== 'All' && !cats.includes(activeCategory)) activeCategory = 'All';
    bar.classList.remove('hidden');
    bar.innerHTML = ['All'].concat(cats).map((c) => `
      <button type="button" class="cat-chip ${activeCategory === c ? 'active' : ''}" role="tab" aria-selected="${activeCategory === c}" data-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>
    `).join('');
  }

  function applyBranding(info) {
    const s = info || {};
    const storeName = String(s.storeName || '').trim() || 'RoboStore';
    const storeTagline = String(s.storeTagline || '').trim() || 'Enter your delivery details to start ordering.';
    const iconUrl = s.storeIconUrl ? safeUrl(s.storeIconUrl) : './icons/logo.webp';
    const themePreset = THEME_COLORS[s.themePreset] ? s.themePreset : 'slate-gold';
    const themeColor = THEME_COLORS[themePreset];

    document.documentElement.setAttribute('data-theme', themePreset);
    document.title = storeName;
    const metaTheme = $('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', themeColor);
    const favicon = $('link-favicon');
    if (favicon) favicon.setAttribute('href', iconUrl);
    const appleIcon = $('link-apple-icon');
    if (appleIcon) appleIcon.setAttribute('href', iconUrl);

    const logoEl = $('store-brand-logo');
    if (logoEl) {
      logoEl.src = iconUrl;
      logoEl.alt = storeName + ' logo';
      logoEl.onerror = () => { logoEl.src = './icons/icon-192.png'; };
    }
    const nameEl = $('store-brand-name');
    if (nameEl) nameEl.textContent = storeName;
    const tagEl = $('store-brand-tagline');
    if (tagEl) tagEl.textContent = storeTagline;
    const installBtn = $('install-btn');
    if (installBtn) installBtn.textContent = `Install ${storeName} app`;

    try {
      localStorage.setItem(STORAGE_BRANDING, JSON.stringify({
        storeName,
        storeTagline,
        storeIconUrl: iconUrl,
        themePreset,
        themeColor
      }));
    } catch (_) {}
  }

  function applyStoreData(data, showFeaturedOnLoad) {
    products = (data.products || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    sellerInfo = data.sellerInfo || {};
    featuredProducts = data.featuredProducts || [];

    applyBranding(sellerInfo);
    renderCategoryBar();
    renderProducts(activeSearchFilter);
    updateCart();

    $('seller-qr-code').src = safeUrl(sellerInfo.qrCodeUrl);
    $('seller-bank-name').textContent = sellerInfo.bankName || 'Bank / E-Wallet';
    $('seller-account-number').textContent = sellerInfo.accountNumber || '—';
    $('seller-account-name').textContent = sellerInfo.accountName || '—';

    $('show-featured-btn').classList.toggle('hidden', featuredProducts.length === 0);
    if (featuredProducts.length > 0 && showFeaturedOnLoad) {
      renderFeaturedProducts(featuredProducts);
      showOverlay('featured-products-overlay');
    }
  }

  async function loadStoreData() {
    $('login-loading').classList.remove('hidden');
    $('login-form').classList.add('hidden');
    $('login-error').classList.add('hidden');

    let hadCache = false;
    try {
      const cached = localStorage.getItem(STORAGE_CATALOG_CACHE);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.products) && parsed.products.length) {
          applyStoreData(parsed, false);
          hadCache = true;
        }
      }
    } catch (_) {}

    try {
      const fresh = await apiGetStoreData();
      try { localStorage.setItem(STORAGE_CATALOG_CACHE, JSON.stringify(fresh)); } catch (_) {}
      applyStoreData(fresh, true);
    } catch (err) {
      if (!hadCache) {
        $('login-error-message').textContent = err.message || 'Could not load store catalog. Check your connection and retry.';
        $('login-error').classList.remove('hidden');
      } else {
        showToast('Showing cached catalog');
      }
    } finally {
      $('login-loading').classList.add('hidden');
      $('login-form').classList.remove('hidden');
    }
  }

  // --- Featured Products & Discounts ---
  function getAppliedDiscount() {
    if (!appliedPackage || !appliedPackage.associatedProducts) return 0;
    const items = String(appliedPackage.associatedProducts).split(',').map((s) => s.trim()).filter(Boolean);
    for (const item of items) {
      const [id, qtyStr] = item.split(':');
      const qty = parseInt(qtyStr || '1', 10) || 1;
      if ((cart[id] || 0) < qty) return 0;
    }
    const exp = new Date(appliedPackage.expirationTime);
    if (!appliedPackage.isDiscountActive || isNaN(exp.getTime()) || exp <= new Date()) {
      return 0;
    }
    let pkgRegular = 0;
    items.forEach((item) => {
      const [id, qtyStr] = item.split(':');
      const qty = parseInt(qtyStr || '1', 10) || 1;
      const p = products.find((x) => x.id === id);
      if (p) pkgRegular += p.price * qty;
    });
    if (String(appliedPackage.discountType).toLowerCase() === 'percentage') {
      return pkgRegular * ((Number(appliedPackage.discountValue) || 0) / 100);
    }
    return Number(appliedPackage.discountValue) || 0;
  }

  function renderFeaturedProducts(list) {
    featuredIntervals.forEach(clearInterval);
    featuredIntervals = [];
    if (countdownInterval) clearInterval(countdownInterval);

    const container = $('featured-products-container');
    const slice = list.slice(0, 3);
    container.innerHTML = slice.map((fp, index) => {
      const imgs = String(fp.imageUrls || '').split(',').map((u) => u.trim()).filter(Boolean).map(safeUrl);
      const mainImg = imgs[0] || './icons/logo.webp';

      let regularPrice = 0;
      const items = String(fp.associatedProducts || '').split(',').map((s) => s.trim()).filter(Boolean);
      items.forEach((item) => {
        const [id, qtyStr] = item.split(':');
        const qty = parseInt(qtyStr || '1', 10) || 1;
        const p = products.find((x) => x.id === id);
        if (p) regularPrice += p.price * qty;
      });

      const exp = new Date(fp.expirationTime);
      const validDiscount = fp.isDiscountActive && !isNaN(exp.getTime()) && exp > new Date();
      let priceHtml = `<span class="tabular" style="font-size:28px;font-weight:800;color:var(--accent);">${escapeHtml(formatCurrency(regularPrice))}</span>`;
      if (validDiscount) {
        const disc = String(fp.discountType).toLowerCase() === 'percentage'
          ? regularPrice * ((Number(fp.discountValue) || 0) / 100)
          : (Number(fp.discountValue) || 0);
        const finalP = Math.max(0, regularPrice - disc);
        const tag = String(fp.discountType).toLowerCase() === 'percentage'
          ? `${fp.discountValue}% off`
          : `${formatCurrency(fp.discountValue)} off`;
        priceHtml = `
          <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
            <span class="tabular" style="font-size:14px;color:var(--ink-muted);text-decoration:line-through;">${escapeHtml(formatCurrency(regularPrice))}</span>
            <span class="tabular" style="font-size:30px;font-weight:800;color:var(--accent);">${escapeHtml(formatCurrency(finalP))}</span>
            <span style="font-size:12px;font-weight:700;color:#fca5a5;">${escapeHtml(tag)}</span>
          </div>`;
      }

      const dots = imgs.length > 1
        ? `<div class="slide-dots">${imgs.map((_, i) => `<span class="slide-dot ${i === 0 ? 'active' : ''}"></span>`).join('')}</div>`
        : '';

      return `
        <article class="featured-slide">
          <span class="featured-pill">Featured package ${index + 1}</span>
          <h2 class="featured-title">${escapeHtml(fp.title)}</h2>
          <div class="featured-media" data-images="${escapeHtml(imgs.join(','))}">
            <img src="${escapeHtml(mainImg)}" alt="${escapeHtml(fp.title)}" class="featured-slide-img">
            ${dots}
          </div>
          <div id="fp-price-${index}">${priceHtml}</div>
          <div id="fp-timer-${index}" class="featured-timer hidden"></div>
          <p class="featured-desc">${escapeHtml(fp.description)}</p>
          <div class="featured-actions">
            <button type="button" class="btn btn-primary featured-buy-btn" data-index="${index}">Add package to cart</button>
            <button type="button" class="btn featured-dismiss-btn">Maybe next time</button>
          </div>
        </article>`;
    }).join('');

    // Slideshows
    container.querySelectorAll('.featured-media').forEach((media) => {
      const imgs = (media.dataset.images || '').split(',').filter(Boolean);
      if (imgs.length <= 1) return;
      const imgEl = media.querySelector('.featured-slide-img');
      const dots = media.querySelectorAll('.slide-dot');
      let idx = 0;
      const iv = setInterval(() => {
        imgEl.style.opacity = '0';
        setTimeout(() => {
          idx = (idx + 1) % imgs.length;
          imgEl.src = imgs[idx];
          dots.forEach((d, di) => d.classList.toggle('active', di === idx));
          imgEl.style.opacity = '1';
        }, 240);
      }, 3500);
      featuredIntervals.push(iv);
    });

    // Countdown timers
    const tick = () => {
      let active = 0;
      slice.forEach((fp, index) => {
        const el = $(`fp-timer-${index}`);
        if (!el) return;
        const diff = new Date(fp.expirationTime) - new Date();
        if (fp.isDiscountActive && diff > 0) {
          active++;
          const d = Math.floor(diff / 86400000);
          const h = Math.floor((diff % 86400000) / 3600000);
          const m = Math.floor((diff % 3600000) / 60000);
          const s = Math.floor((diff % 60000) / 1000);
          el.textContent = `Promo ends in ${d > 0 ? d + 'd ' : ''}${h}h ${m}m ${s}s`;
          el.classList.remove('hidden');
        } else {
          el.classList.add('hidden');
        }
      });
      if (active === 0 && countdownInterval) clearInterval(countdownInterval);
    };
    tick();
    countdownInterval = setInterval(tick, 1000);
  }

  function handleFeaturedBuy(e) {
    if (e.target.closest('.featured-dismiss-btn')) {
      hideOverlay('featured-products-overlay');
      return;
    }
    const btn = e.target.closest('.featured-buy-btn');
    if (!btn) return;
    const fp = featuredProducts[parseInt(btn.dataset.index, 10)];
    if (!fp || !fp.associatedProducts) return;

    appliedPackage = fp;
    try { localStorage.setItem(STORAGE_PKG, JSON.stringify(fp)); } catch (_) {}

    let added = 0;
    String(fp.associatedProducts).split(',').map((s) => s.trim()).filter(Boolean).forEach((item) => {
      const [id, qtyStr] = item.split(':');
      const qty = parseInt(qtyStr || '1', 10) || 1;
      if (products.find((p) => p.id === id)) {
        cart[id] = (cart[id] || 0) + qty;
        added += qty;
      }
    });

    if (added > 0) {
      updateCart();
      hideOverlay('featured-products-overlay');
      showToast('Featured package added to cart');
      if (user && user.name) {
        if (!orderReferenceNumber) generateOrderReference();
        $('user-welcome').textContent = `Hi, ${user.name.split(' ')[0]}`;
        $('order-ref-number').textContent = orderReferenceNumber;
        showPage('store-page');
      } else {
        showPage('login-page');
      }
    }
  }

  // --- Catalog Rendering ---
  function renderProducts(filter = '') {
    activeSearchFilter = String(filter || '');
    const q = activeSearchFilter.trim().toLowerCase();
    const list = products.filter((p) => {
      if (activeCategory !== 'All' && String(p.category || '').trim() !== activeCategory) return false;
      if (!q) return true;
      return String(p.name || '').toLowerCase().includes(q)
        || String(p.description || '').toLowerCase().includes(q)
        || String(p.category || '').toLowerCase().includes(q);
    });
    const el = $('product-list');

    if (list.length === 0) {
      el.innerHTML = `<p style="grid-column:1/-1;text-align:center;color:var(--ink-muted);padding:32px 0;">No products found.</p>`;
      return;
    }

    el.innerHTML = list.map((p) => {
      const img = safeUrl(p.imageUrl);
      const qty = cart[p.id] || 0;
      const hasStock = typeof p.stock === 'number' && !isNaN(p.stock);
      const isOut = hasStock && p.stock <= 0;
      const isLow = hasStock && p.stock > 0 && p.stock <= 5;
      const stockBadge = isOut
        ? `<span class="stock-badge out">Out of stock</span>`
        : (isLow ? `<span class="stock-badge low">Only ${p.stock} left</span>` : '');
      const addDisabled = isOut || (hasStock && qty >= p.stock) ? 'disabled' : '';
      return `
        <article class="product-card ${isOut ? 'out-of-stock' : ''}" data-card-id="${escapeHtml(p.id)}">
          <button type="button" class="product-img-btn" data-preview-img="${escapeHtml(img)}" data-preview-name="${escapeHtml(p.name)}">
            <img src="${escapeHtml(img)}" alt="${escapeHtml(p.name)}" loading="lazy">
          </button>
          <div class="product-body">
            <h3 class="product-name">${escapeHtml(p.name)}</h3>
            <p class="product-desc">${escapeHtml(p.description)}</p>
            ${stockBadge}
            <div class="product-foot">
              <span class="product-price">${escapeHtml(formatCurrency(p.price))}</span>
              <div class="qty-control">
                <button type="button" class="qty-btn remove-btn" data-id="${escapeHtml(p.id)}" aria-label="Remove ${escapeHtml(p.name)}">−</button>
                <span class="qty-val" id="qty-${escapeHtml(p.id)}">${qty}</span>
                <button type="button" class="qty-btn add add-btn" data-id="${escapeHtml(p.id)}" aria-label="Add ${escapeHtml(p.name)}" ${addDisabled}>+</button>
              </div>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function addToCart(id) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    const hasStock = typeof p.stock === 'number' && !isNaN(p.stock);
    const cur = cart[id] || 0;
    if (hasStock && cur >= p.stock) {
      showToast(p.stock <= 0 ? `${p.name} is out of stock` : `Only ${p.stock} available for ${p.name}`);
      return;
    }
    cart[id] = cur + 1;
    updateCart();
  }

  function removeFromCart(id) {
    if (cart[id] > 0) {
      cart[id]--;
      if (cart[id] === 0) delete cart[id];
    }
    updateCart();
  }

  function toggleCart() {
    isCartVisible = !isCartVisible;
    $('cart-widget-container').classList.toggle('open', isCartVisible);
    $('cart-toggle-open-btn').classList.toggle('hidden-fab', isCartVisible);
  }

  function updateCart() {
    const ids = Object.keys(cart).filter((id) => products.some((p) => p.id === id));
    let subtotal = 0;
    let totalCount = 0;

    if (ids.length === 0) {
      $('cart-items').innerHTML = '';
      $('cart-empty-msg').classList.remove('hidden');
      $('checkout-button').classList.add('hidden');
      $('clear-cart-btn').classList.add('hidden');
      if (isCartVisible) toggleCart();
    } else {
      $('cart-empty-msg').classList.add('hidden');
      $('checkout-button').classList.remove('hidden');
      $('clear-cart-btn').classList.remove('hidden');
      $('cart-items').innerHTML = ids.map((id) => {
        const p = products.find((x) => x.id === id);
        const q = cart[id];
        subtotal += p.price * q;
        totalCount += q;
        return `
          <div class="cart-row">
            <div style="min-width:0;">
              <div class="cart-row-name">${escapeHtml(p.name)}</div>
              <div class="cart-row-sub">${escapeHtml(formatCurrency(p.price))} x ${q}</div>
            </div>
            <div class="qty-control">
              <button type="button" class="qty-btn remove-btn" style="width:28px;height:28px;font-size:15px;" data-id="${escapeHtml(id)}">−</button>
              <span class="qty-val" style="min-width:18px;font-size:13px;">${q}</span>
              <button type="button" class="qty-btn add add-btn" style="width:28px;height:28px;font-size:15px;" data-id="${escapeHtml(id)}">+</button>
            </div>
          </div>`;
      }).join('');
    }

    const discount = getAppliedDiscount();
    const finalTotal = Math.max(0, subtotal - discount);
    $('cart-total').textContent = formatCurrency(finalTotal);

    const discEl = $('cart-discount-info');
    if (discount > 0) {
      discEl.textContent = `Package discount: -${formatCurrency(discount)}`;
      discEl.classList.remove('hidden');
    } else {
      discEl.classList.add('hidden');
    }

    const badge = $('cart-count-badge');
    if (totalCount > 0) {
      badge.textContent = String(totalCount);
      badge.classList.remove('hidden');
      $('nav-forward-to-checkout').classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
      $('nav-forward-to-checkout').classList.add('hidden');
    }

    products.forEach((p) => {
      const qty = cart[p.id] || 0;
      const qEl = $(`qty-${p.id}`);
      if (qEl) qEl.textContent = String(qty);
      const card = document.querySelector(`[data-card-id="${CSS.escape(p.id)}"]`);
      if (card) {
        const addBtn = card.querySelector('.add-btn');
        const hasStock = typeof p.stock === 'number' && !isNaN(p.stock);
        if (addBtn) addBtn.disabled = hasStock && (p.stock <= 0 || qty >= p.stock);
      }
    });

    try { localStorage.setItem(STORAGE_CART, JSON.stringify(cart)); } catch (_) {}
  }

  // --- Search ---
  function handleSearch() {
    const q = $('search-input').value.trim().toLowerCase();
    renderProducts(q);
    const box = $('search-results');
    if (!q) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    const matches = products.filter((p) => String(p.name || '').toLowerCase().includes(q) || String(p.description || '').toLowerCase().includes(q));
    box.classList.remove('hidden');
    if (!matches.length) {
      box.innerHTML = `<p style="padding:14px;text-align:center;color:var(--ink-muted);margin:0;">No results found.</p>`;
      return;
    }
    box.innerHTML = matches.map((p) => `
      <button type="button" class="search-result-row" data-id="${escapeHtml(p.id)}">
        <img src="${escapeHtml(safeUrl(p.imageUrl))}" alt="">
        <div>
          <div style="font-weight:600;color:var(--ink);">${escapeHtml(p.name)}</div>
          <div class="tabular" style="font-size:12px;color:var(--accent);">${escapeHtml(formatCurrency(p.price))}</div>
        </div>
      </button>`).join('');
  }

  // --- Checkout & Payment ---
  function showCheckout() {
    if (isCartVisible) toggleCart();
    if (!orderReferenceNumber) generateOrderReference();

    $('summary-user-details').innerHTML = `
      <h2 class="section-title">Delivery details</h2>
      <div class="summary-card" style="font-size:13px;">
        <div><strong style="color:var(--ink-muted);">Name:</strong> <span style="color:var(--ink);">${escapeHtml(user.name)}</span></div>
        <div><strong style="color:var(--ink-muted);">Contact:</strong> <span class="mono" style="color:var(--ink);">${escapeHtml(user.contact)}</span></div>
        <div><strong style="color:var(--ink-muted);">Address:</strong> <span style="color:var(--ink);">${escapeHtml(user.address)}</span></div>
        <div style="margin-top:4px;"><strong style="color:var(--ink-muted);">Ref:</strong> <span class="mono" style="color:var(--accent);">${escapeHtml(orderReferenceNumber)}</span></div>
      </div>`;

    let subtotal = 0;
    const html = Object.keys(cart).map((id) => {
      const p = products.find((x) => x.id === id);
      if (!p) return '';
      const q = cart[id];
      const lineTotal = p.price * q;
      subtotal += lineTotal;
      return `
        <div class="summary-item">
          <img src="${escapeHtml(safeUrl(p.imageUrl))}" alt="${escapeHtml(p.name)}" data-preview-img="${escapeHtml(safeUrl(p.imageUrl))}" data-preview-name="${escapeHtml(p.name)}">
          <div style="flex:1;min-width:0;">
            <div style="font-weight:600;color:var(--ink);">${escapeHtml(p.name)}</div>
            <div class="tabular" style="font-size:12px;color:var(--ink-muted);">Qty ${q} at ${escapeHtml(formatCurrency(p.price))}</div>
          </div>
          <div class="tabular" style="font-weight:700;color:var(--ink);">${escapeHtml(formatCurrency(lineTotal))}</div>
        </div>`;
    }).join('');

    const disc = getAppliedDiscount();
    const grand = Math.max(0, subtotal - disc);
    $('summary-items').innerHTML = html + (disc > 0
      ? `<div class="alert alert-error" style="display:flex;justify-content:space-between;margin-bottom:10px;"><span>Package discount (${escapeHtml(appliedPackage.title)})</span><span class="tabular">-${escapeHtml(formatCurrency(disc))}</span></div>`
      : '');
    $('summary-grandtotal').textContent = formatCurrency(grand);
    showPage('checkout-page');
  }

  async function handleOrderSubmit() {
    if (!navigator.onLine) {
      $('failure-message').textContent = 'You are offline. Reconnect to the internet before placing your order.';
      showOverlay('failure-modal');
      return;
    }

    const orderItems = [];
    let totalFee = 0;
    Object.keys(cart).forEach((id) => {
      const p = products.find((x) => x.id === id);
      if (p && cart[id] > 0) {
        orderItems.push({ id: p.id, name: p.name, quantity: cart[id], price: p.price });
        totalFee += p.price * cart[id];
      }
    });
    if (!orderItems.length) {
      $('failure-message').textContent = 'Your cart is empty.';
      showOverlay('failure-modal');
      return;
    }

    if (!orderReferenceNumber) generateOrderReference();
    const orderData = {
      timestamp: new Date().toISOString(),
      orderRef: orderReferenceNumber,
      user,
      items: orderItems,
      totalFee: Math.max(0, totalFee - getAppliedDiscount())
    };

    $('processing-message').textContent = 'Submitting order...';
    showOverlay('processing-overlay');
    let result = null;
    let orderErr = '';
    for (let i = 0; i < 3; i++) {
      try {
        result = await apiPost('submitOrder', { orderData });
        break;
      } catch (err) {
        orderErr = err && err.message ? err.message : 'Server error.';
        if (/out of stock|left in stock|unpaid orders|incomplete/i.test(orderErr)) break;
        if (i < 2) await new Promise((r) => setTimeout(r, 1000));
      }
    }
    hideOverlay('processing-overlay');

    if (result) {
      const verifiedTotal = (typeof result.totalFee === 'number') ? result.totalFee : orderData.totalFee;
      paymentTotalDue = verifiedTotal;
      $('payment-exact-total').textContent = formatCurrency(verifiedTotal);
      savePendingPayment(orderReferenceNumber, verifiedTotal);
      try { localStorage.setItem(STORAGE_LAST_REF, orderReferenceNumber); } catch (_) {}
      if (result.adjusted) {
        showToast(`Order total updated to ${formatCurrency(verifiedTotal)} from latest catalog prices`);
      }
      showOverlay('payment-overlay');
    } else {
      $('failure-message').textContent = orderErr || 'Could not submit your order. Check stock availability or try again shortly.';
      showOverlay('failure-modal');
    }
  }

  async function handleFileSelect(e) {
    const file = e.target.files[0];
    if (file && file.type.startsWith('image/')) {
      $('receipt-compress-note').classList.add('hidden');
      try {
        const compressed = await compressImageToBase64(file);
        paymentScreenshot = {
          fileName: file.name.replace(/\.[^.]+$/, '') + '.jpg',
          fileType: compressed.fileType,
          base64Data: compressed.base64Data
        };
        $('receipt-compress-note').classList.remove('hidden');
        $('order-paid-btn').classList.remove('hidden');
        $('order-paid-instruction').classList.remove('hidden');
        $('order-paid-btn').scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {
        const reader = new FileReader();
        reader.onload = (ev) => {
          paymentScreenshot = {
            fileName: file.name,
            fileType: file.type,
            base64Data: String(ev.target.result || '').split(',')[1]
          };
          $('order-paid-btn').classList.remove('hidden');
          $('order-paid-instruction').classList.remove('hidden');
        };
        reader.readAsDataURL(file);
      }
    } else {
      paymentScreenshot = null;
      $('receipt-compress-note').classList.add('hidden');
      $('order-paid-btn').classList.add('hidden');
      $('order-paid-instruction').classList.add('hidden');
    }
  }

  async function handleOrderPaid() {
    if (!paymentScreenshot) return;
    const rawRef = $('payment-ref-input').value.trim();
    const normRef = rawRef.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
    if (normRef.length < 6) {
      $('failure-message').textContent = 'Enter the payment reference number from your GCash/bank receipt (at least 6 characters).';
      showOverlay('failure-modal');
      return;
    }

    const targetRef = (pendingPayment && pendingPayment.orderRef) || orderReferenceNumber;
    $('processing-message').textContent = 'Uploading payment receipt...';
    showOverlay('processing-overlay');

    const paymentData = {
      orderRef: targetRef,
      paymentRef: normRef,
      fileName: paymentScreenshot.fileName,
      fileType: paymentScreenshot.fileType,
      base64Data: paymentScreenshot.base64Data
    };

    let result = null;
    let lastError = '';
    for (let i = 0; i < 3; i++) {
      try {
        result = await apiPost('submitPayment', { paymentData });
        break;
      } catch (err) {
        lastError = err && err.message ? err.message : 'Server error.';
        // Don't retry validation errors (like duplicate payment ref)
        if (/already been used|valid payment reference|not found/i.test(lastError)) break;
        if (i < 2) await new Promise((r) => setTimeout(r, 1000));
      }
    }
    hideOverlay('processing-overlay');

    if (result) {
      hideOverlay('payment-overlay');
      const today = new Date();
      const min = new Date(today.getTime() + 7 * 86400000);
      const max = new Date(today.getTime() + 14 * 86400000);
      const opts = { month: 'short', day: 'numeric' };
      $('arrival-date').textContent = `${min.toLocaleDateString('en-US', opts)} - ${max.toLocaleDateString('en-US', opts)}, ${max.getFullYear()}`;
      $('success-order-ref').textContent = targetRef;
      try { localStorage.setItem(STORAGE_LAST_REF, targetRef); } catch (_) {}
      showOverlay('success-overlay');

      cart = {};
      paymentScreenshot = null;
      appliedPackage = null;
      clearPendingPayment();
      try {
        localStorage.removeItem(STORAGE_CART);
        localStorage.removeItem(STORAGE_PKG);
      } catch (_) {}
      $('payment-ref-input').value = '';
      $('payment-screenshot').value = '';
      $('receipt-compress-note').classList.add('hidden');
      $('order-paid-btn').classList.add('hidden');
      $('order-paid-instruction').classList.add('hidden');
      updateCart();
      generateOrderReference();
      $('order-ref-number').textContent = orderReferenceNumber;
      apiGetStoreData().then((fresh) => {
        try { localStorage.setItem(STORAGE_CATALOG_CACHE, JSON.stringify(fresh)); } catch (_) {}
        applyStoreData(fresh, false);
      }).catch(() => {});
    } else {
      $('failure-message').textContent = lastError
        ? lastError
        : `Could not upload receipt for order ${targetRef}. Your order is saved — retry from the top banner or contact the seller at ${sellerInfo.contactNumber || 'their number'}.`;
      showOverlay('failure-modal');
    }
  }

  // --- Track Order ---
  function openTrackOverlay() {
    $('track-error').classList.add('hidden');
    $('track-result').classList.add('hidden');
    const lastRef = localStorage.getItem(STORAGE_LAST_REF) || (pendingPayment && pendingPayment.orderRef) || '';
    if (!$('track-ref-input').value && lastRef) {
      $('track-ref-input').value = lastRef;
    }
    showOverlay('track-overlay');
    setTimeout(() => $('track-ref-input').focus(), 60);
  }

  async function handleTrackSubmit(e) {
    e.preventDefault();
    const ref = $('track-ref-input').value.trim().toUpperCase();
    if (!ref) return;
    const btn = $('track-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Checking...';
    $('track-error').classList.add('hidden');
    $('track-result').classList.add('hidden');

    try {
      let data = null;
      try {
        const res = await fetch(`${API_URL}?action=trackOrder&ref=${encodeURIComponent(ref)}`, {
          redirect: 'follow',
          cache: 'no-store'
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      } catch (_) {
        // Fallback to POST (more reliable behind some mobile proxies / WebViews)
        const postRes = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'trackOrder', orderRef: ref }),
          redirect: 'follow',
          cache: 'no-store'
        });
        if (!postRes.ok) throw new Error(`Server returned HTTP ${postRes.status}.`);
        data = await postRes.json();
      }
      if (!data || !data.ok) {
        throw new Error((data && data.error) || 'Order not found.');
      }
      try { localStorage.setItem(STORAGE_LAST_REF, data.orderRef || ref); } catch (_) {}
      renderTrackResult(data);
    } catch (err) {
      $('track-error').textContent = !navigator.onLine
        ? 'You are offline. Reconnect to check your order status.'
        : (err.message || 'Could not retrieve order details right now. Please try again.');
      $('track-error').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Check';
    }
  }

  function renderTrackResult(data) {
    const stages = ['Pending Payment', 'Paid', 'Verified', 'Processing', 'Shipped'];
    const st = String(data.paymentStatus || 'Pending Payment');
    let activeIdx = stages.indexOf(st);
    if (st === 'Completed') activeIdx = 5;
    const isCancelled = st === 'Cancelled' || st === 'Refunded';

    const statusHints = {
      'Pending Payment': 'Order received — waiting for your payment screenshot.',
      'Paid': 'Receipt received — waiting for seller verification.',
      'Verified': 'Payment verified — queued for packing.',
      'Processing': 'Your items are being prepared.',
      'Shipped': 'Your order is on the way.',
      'Completed': 'Order completed.',
      'Cancelled': 'This order was cancelled.',
      'Refunded': 'This order was refunded.'
    };

    const stepsHtml = isCancelled
      ? `<div class="alert alert-error" style="margin:10px 0;">${escapeHtml(statusHints[st] || ('This order is marked ' + st + '.'))}</div>`
      : `<div class="track-steps">${stages.map((label, i) => {
          const short = label === 'Pending Payment' ? 'Pending' : label;
          const cls = i < activeIdx ? 'done' : (i === activeIdx ? 'current' : '');
          return `<div class="track-step ${cls}"><span class="track-dot"></span><span>${escapeHtml(short)}</span></div>`;
        }).join('')}</div>`;

    const items = Array.isArray(data.parsedItems) && data.parsedItems.length
      ? data.parsedItems
      : (data.items ? [{ name: data.items, qty: 1 }] : []);
    const itemsHtml = items.map((it) => `<li><span>${escapeHtml(it.name)}</span><span class="mono">x${escapeHtml(it.qty)}</span></li>`).join('');
    const placed = data.timestamp ? new Date(data.timestamp).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const updated = data.updatedAt ? new Date(data.updatedAt).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const needsReceipt = st === 'Pending Payment' && data.hasReceipt === false;

    $('track-result').innerHTML = `
      <div class="track-card">
        <div class="track-status-head">
          <strong class="mono" style="color:var(--accent);">${escapeHtml(data.orderRef)}</strong>
          <span style="font-weight:700;color:var(--ink);">${escapeHtml(st)}</span>
        </div>
        <div style="font-size:12px;color:var(--ink-secondary);margin-bottom:4px;">${escapeHtml(statusHints[st] || '')}</div>
        ${data.buyerMasked ? `<div style="font-size:11px;color:var(--ink-muted);">Customer: <strong style="color:var(--ink);">${escapeHtml(data.buyerMasked)}</strong></div>` : ''}
        ${placed ? `<div style="font-size:11px;color:var(--ink-muted);">Placed ${escapeHtml(placed)}${updated ? ' — updated ' + escapeHtml(updated) : ''}</div>` : ''}
        ${typeof data.hasReceipt === 'boolean' ? `<div style="font-size:11px;color:var(--ink-muted);margin-top:2px;">Payment receipt: <strong style="color:${data.hasReceipt ? 'var(--ok)' : 'var(--ink)'};">${data.hasReceipt ? 'Uploaded' : 'Not uploaded yet'}</strong></div>` : ''}
        ${stepsHtml}
        <ul class="track-items">${itemsHtml}</ul>
        <div style="display:flex;justify-content:space-between;font-weight:700;color:var(--ink);padding-top:4px;">
          <span>Total</span>
          <span class="tabular" style="color:var(--accent);">${escapeHtml(formatCurrency(data.totalFee))}</span>
        </div>
        ${data.customerNote ? `<div class="track-note"><strong>Update from seller:</strong> ${escapeHtml(data.customerNote)}</div>` : ''}
        ${needsReceipt ? `<button id="track-upload-receipt-btn" type="button" class="btn btn-primary btn-full btn-sm" style="margin-top:12px;">Upload payment receipt</button>` : ''}
      </div>`;
    $('track-result').classList.remove('hidden');

    const uploadBtn = $('track-upload-receipt-btn');
    if (uploadBtn) {
      uploadBtn.addEventListener('click', () => {
        orderReferenceNumber = data.orderRef;
        paymentTotalDue = Number(data.totalFee) || 0;
        savePendingPayment(data.orderRef, paymentTotalDue);
        $('payment-exact-total').textContent = formatCurrency(paymentTotalDue);
        hideOverlay('track-overlay');
        showOverlay('payment-overlay');
      });
    }
  }

  function showImagePreview(src, caption) {
    $('preview-image-content').src = safeUrl(src);
    $('preview-image-caption').textContent = caption || '';
    showOverlay('image-preview-overlay');
  }

  // --- Events ---
  function bindEvents() {
    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      user = {
        name: $('user-name').value.trim(),
        contact: $('user-contact').value.trim(),
        address: $('user-address').value.trim()
      };
      try { localStorage.setItem(STORAGE_USER, JSON.stringify(user)); } catch (_) {}
      generateOrderReference();
      $('user-welcome').textContent = `Hi, ${user.name.split(' ')[0]}`;
      $('order-ref-number').textContent = orderReferenceNumber;
      $('nav-forward-to-store').classList.remove('hidden');
      showPage('store-page');
    });

    $('nav-forward-to-store').addEventListener('click', () => {
      if (!user.name) return;
      if (!orderReferenceNumber) generateOrderReference();
      $('user-welcome').textContent = `Hi, ${user.name.split(' ')[0]}`;
      $('order-ref-number').textContent = orderReferenceNumber;
      showPage('store-page');
    });

    $('nav-back-to-login').addEventListener('click', () => showPage('login-page'));
    $('nav-forward-to-checkout').addEventListener('click', showCheckout);
    $('back-to-store-btn').addEventListener('click', () => showPage('store-page'));
    $('retry-load-btn').addEventListener('click', loadStoreData);

    $('edit-details-btn').addEventListener('click', () => {
      $('edit-user-name').value = user.name || '';
      $('edit-user-contact').value = user.contact || '';
      $('edit-user-address').value = user.address || '';
      showOverlay('edit-details-overlay');
    });
    $('close-details-btn').addEventListener('click', () => hideOverlay('edit-details-overlay'));
    $('edit-details-form').addEventListener('submit', (e) => {
      e.preventDefault();
      user = {
        name: $('edit-user-name').value.trim(),
        contact: $('edit-user-contact').value.trim(),
        address: $('edit-user-address').value.trim()
      };
      try { localStorage.setItem(STORAGE_USER, JSON.stringify(user)); } catch (_) {}
      $('user-welcome').textContent = `Hi, ${user.name.split(' ')[0]}`;
      hideOverlay('edit-details-overlay');
      showToast('Delivery details updated');
    });

    $('show-featured-btn').addEventListener('click', () => {
      if (featuredProducts.length) {
        renderFeaturedProducts(featuredProducts);
        showOverlay('featured-products-overlay');
      }
    });
    $('featured-close-btn').addEventListener('click', () => hideOverlay('featured-products-overlay'));
    $('featured-products-container').addEventListener('click', handleFeaturedBuy);

    $('search-button').addEventListener('click', () => {
      showOverlay('search-overlay');
      setTimeout(() => $('search-input').focus(), 60);
    });
    $('search-close-btn').addEventListener('click', () => hideOverlay('search-overlay'));
    $('search-input').addEventListener('input', handleSearch);
    $('search-results').addEventListener('click', (e) => {
      const row = e.target.closest('.search-result-row');
      if (!row) return;
      addToCart(row.dataset.id);
      hideOverlay('search-overlay');
      $('search-input').value = '';
      $('search-results').classList.add('hidden');
      renderProducts('');
      showToast('Added to cart');
    });

    $('product-list').addEventListener('click', (e) => {
      const preview = e.target.closest('[data-preview-img]');
      if (preview) return showImagePreview(preview.dataset.previewImg, preview.dataset.previewName);
      const add = e.target.closest('.add-btn');
      if (add) return addToCart(add.dataset.id);
      const rem = e.target.closest('.remove-btn');
      if (rem) return removeFromCart(rem.dataset.id);
    });

    $('cart-items').addEventListener('click', (e) => {
      const add = e.target.closest('.add-btn');
      if (add) return addToCart(add.dataset.id);
      const rem = e.target.closest('.remove-btn');
      if (rem) return removeFromCart(rem.dataset.id);
    });

    $('summary-items').addEventListener('click', (e) => {
      const img = e.target.closest('[data-preview-img]');
      if (img) showImagePreview(img.dataset.previewImg, img.dataset.previewName);
    });

    $('cart-toggle-open-btn').addEventListener('click', toggleCart);
    $('cart-toggle-close-btn').addEventListener('click', toggleCart);
    $('clear-cart-btn').addEventListener('click', () => {
      cart = {};
      appliedPackage = null;
      try { localStorage.removeItem(STORAGE_PKG); } catch (_) {}
      updateCart();
      showToast('Cart cleared');
    });
    $('category-bar').addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-chip');
      if (!chip) return;
      activeCategory = chip.dataset.cat || 'All';
      renderCategoryBar();
      renderProducts(activeSearchFilter);
    });
    $('copy-account-btn').addEventListener('click', () => copyText(sellerInfo.accountNumber, 'Account number'));
    $('copy-total-btn').addEventListener('click', () => copyText((Number(paymentTotalDue) || 0).toFixed(2), 'Exact amount'));
    $('pay-later-btn').addEventListener('click', () => {
      hideOverlay('payment-overlay');
      showToast('Order saved — use the banner at the top to upload your receipt');
      showPage('store-page');
    });
    $('resume-payment-btn').addEventListener('click', () => {
      if (!pendingPayment) return;
      orderReferenceNumber = pendingPayment.orderRef;
      paymentTotalDue = Number(pendingPayment.totalFee) || 0;
      $('payment-exact-total').textContent = formatCurrency(paymentTotalDue);
      showOverlay('payment-overlay');
    });
    $('dismiss-pending-btn').addEventListener('click', clearPendingPayment);

    $('track-order-login-btn').addEventListener('click', openTrackOverlay);
    $('track-order-store-btn').addEventListener('click', openTrackOverlay);
    $('close-track-btn').addEventListener('click', () => hideOverlay('track-overlay'));
    $('track-form').addEventListener('submit', handleTrackSubmit);

    $('checkout-button').addEventListener('click', showCheckout);
    $('order-now-btn').addEventListener('click', handleOrderSubmit);
    $('payment-screenshot').addEventListener('change', handleFileSelect);
    $('order-paid-btn').addEventListener('click', handleOrderPaid);
    $('failure-close-btn').addEventListener('click', () => hideOverlay('failure-modal'));
    $('continue-shopping-btn').addEventListener('click', () => {
      hideOverlay('success-overlay');
      showPage('store-page');
    });

    $('preview-close-btn').addEventListener('click', () => hideOverlay('image-preview-overlay'));
    $('image-preview-overlay').addEventListener('click', (e) => {
      if (e.target === $('image-preview-overlay')) hideOverlay('image-preview-overlay');
    });

    // Install prompt
    $('install-btn').addEventListener('click', async () => {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (_) {}
      deferredInstall = null;
      $('install-wrap').classList.add('hidden');
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstall = e;
      $('install-wrap').classList.remove('hidden');
    });
    window.addEventListener('appinstalled', () => {
      deferredInstall = null;
      $('install-wrap').classList.add('hidden');
    });

    window.addEventListener('online', updateOnlineBanner);
    window.addEventListener('offline', updateOnlineBanner);
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }

  updateOnlineBanner();
  loadLocalState();
  try {
    const cachedBrand = JSON.parse(localStorage.getItem(STORAGE_BRANDING) || 'null');
    if (cachedBrand) applyBranding(cachedBrand);
  } catch (_) {}
  bindEvents();
  loadStoreData();
})();
