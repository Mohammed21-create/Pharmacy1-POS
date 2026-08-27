(async function () {
  const user = Auth.requireRole('cashier');
  if (!user) return;

  const config = await AppConfig.get();
  AppConfig.applyBranding(config);
  const money = (v) => formatMoney(v, config.currencySymbol);

  document.getElementById('user-name').textContent = user.name;
  document.getElementById('user-branch').textContent = user.branch?.name || 'Cashier';
  document.getElementById('branch-pill').textContent = user.branch?.name || 'No branch assigned';
  document.getElementById('user-initial').textContent = user.name.charAt(0).toUpperCase();
  // Two copies of these controls exist - desktop sidebar + the Settings page
  // (reachable via the bottom nav's "More" tab, since the sidebar is hidden
  // below 860px, i.e. on phones). Both need wiring up.
  document.querySelectorAll('.logout-trigger').forEach((btn) => btn.addEventListener('click', Auth.logout));

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js').catch(() => {});

  // ---------- Theme toggle ----------
  const themeBtns = document.querySelectorAll('.theme-toggle-trigger');
  function syncThemeLabel() {
    const label = Theme.get() === 'dark' ? 'Dark mode' : 'Light mode';
    document.querySelectorAll('.theme-toggle-label').forEach((el) => { el.textContent = label; });
  }
  syncThemeLabel();
  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      Theme.toggle();
      syncThemeLabel();
      AppConfig.applyBranding(config);
    });
  });

  // ---------- Navigation ----------
  const pages = document.querySelectorAll('.page');
  const navButtons = document.querySelectorAll('.nav-item[data-page]');
  function showPage(name) {
    pages.forEach((p) => p.classList.toggle('active', p.id === `page-${name}`));
    navButtons.forEach((b) => b.classList.toggle('active', b.dataset.page === name));
    if (name === 'my-sales') loadMySales();
    if (name === 'printer') refreshPrinterStatus();
  }
  navButtons.forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));

  function openModal(id) { document.getElementById(id).classList.add('visible'); }
  function closeModal(id) {
    document.getElementById(id).classList.remove('visible');
    if (id === 'scanner-modal') stopScanner();
  }
  document.querySelectorAll('[data-close]').forEach((btn) =>
    btn.addEventListener('click', () => closeModal(btn.dataset.close))
  );
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) =>
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(backdrop.id); })
  );

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  // ================= PRODUCT SEARCH =================
  const searchInput = document.getElementById('pos-search');
  const resultsBox = document.getElementById('product-results');

  function stockNote(product) {
    if (product.stockStatus === 'out_of_stock') return '<span class="text-danger">Out of stock</span>';
    if (product.expiryStatus === 'expired') return '<span class="text-danger">Expired</span>';
    if (product.stockStatus === 'low_stock') return `<span class="text-accent">${product.quantity} left</span>`;
    return `<span class="text-muted">${product.quantity} in stock</span>`;
  }

  let lastSearchResults = [];

  function renderResults(products) {
    lastSearchResults = products;
    document.getElementById('pos-empty').classList.toggle('hidden', products.length > 0 || searchInput.value === '');
    resultsBox.innerHTML = products
      .map((p) => {
        const unavailable = p.stockStatus === 'out_of_stock' || p.expiryStatus === 'expired';
        return `<button class="product-tile" data-id="${p._id}" ${unavailable ? 'disabled' : ''}>
          <div class="name">${escapeHtml(p.name)}</div>
          <div class="cat">${escapeHtml(p.category || '')}</div>
          <div class="price">${money(p.sellingPrice)}</div>
          <div class="stock">${stockNote(p)}</div>
        </button>`;
      })
      .join('');
  }

  async function search() {
    const q = searchInput.value.trim();
    if (!q) {
      resultsBox.innerHTML = '';
      lastSearchResults = [];
      document.getElementById('pos-empty').classList.remove('hidden');
      return;
    }
    try {
      const { products } = await Api.get(`/api/products?search=${encodeURIComponent(q)}`);
      renderResults(products);
    } catch (err) {
      toast(err.message, 'danger');
    }
  }
  searchInput.addEventListener('input', debounce(search, 250));

  // Enter key acts as a barcode scan: try an exact barcode match first.
  searchInput.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const code = searchInput.value.trim();
    if (!code) return;
    const found = await lookupBarcodeAndAdd(code);
    if (found) {
      searchInput.value = '';
      resultsBox.innerHTML = '';
      document.getElementById('pos-empty').classList.remove('hidden');
    }
    // if not found, fall through to the normal name search already in progress
  });

  /** Looks up a scanned/typed barcode and adds it to the cart. Returns true on success. */
  async function lookupBarcodeAndAdd(code) {
    try {
      const { product } = await Api.get(`/api/products/barcode/${encodeURIComponent(code)}`);
      addToCart(product);
      return true;
    } catch {
      return false;
    }
  }

  resultsBox.addEventListener('click', (e) => {
    const tile = e.target.closest('.product-tile');
    if (!tile || tile.disabled) return;
    const product = lastSearchResults.find((p) => p._id === tile.dataset.id);
    if (product) addToCart(product);
  });

  // ================= CAMERA BARCODE SCANNER (optional) =================
  // Entirely additive: the search box above always works for typing a name
  // or a barcode by hand. This just gives the cashier a quicker option when
  // their device has a usable camera.
  let html5QrCode = null;
  let scannerRunning = false;

  function cameraScanSupported() {
    return typeof Html5Qrcode !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  }

  async function startScanner() {
    const unsupportedBox = document.getElementById('scanner-unsupported');
    const viewport = document.getElementById('scanner-viewport');

    if (!cameraScanSupported()) {
      unsupportedBox.classList.remove('hidden');
      viewport.classList.add('hidden');
      return;
    }
    unsupportedBox.classList.add('hidden');
    viewport.classList.remove('hidden');

    try {
      html5QrCode = new Html5Qrcode('scanner-viewport');
      await html5QrCode.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 150 } },
        async (decodedText) => {
          // Pause briefly after a hit so the same code isn't scanned repeatedly.
          if (!scannerRunning) return;
          scannerRunning = false;
          const found = await lookupBarcodeAndAdd(decodedText.trim());
          toast(found ? 'Added to cart' : `No product found for "${decodedText}"`, found ? 'success' : 'danger');
          setTimeout(() => { scannerRunning = true; }, 1200);
        },
        () => {
          /* per-frame "no barcode found" - expected constantly, ignore */
        }
      );
      scannerRunning = true;
    } catch (err) {
      unsupportedBox.textContent = `Could not start the camera: ${err.message || err}. You can still search or type the barcode above.`;
      unsupportedBox.classList.remove('hidden');
      viewport.classList.add('hidden');
    }
  }

  function stopScanner() {
    scannerRunning = false;
    if (html5QrCode) {
      html5QrCode
        .stop()
        .then(() => html5QrCode.clear())
        .catch(() => {})
        .finally(() => { html5QrCode = null; });
    }
  }

  document.getElementById('open-scanner-btn').addEventListener('click', () => {
    openModal('scanner-modal');
    startScanner();
  });

  // ================= CART =================
  let cart = []; // { productId, name, price, quantity, available }

  function addToCart(product) {
    if (product.stockStatus === 'out_of_stock') return toast('That product is out of stock', 'danger');
    if (product.expiryStatus === 'expired') return toast('That product has expired', 'danger');

    const existing = cart.find((line) => line.productId === product._id);
    const currentQty = existing ? existing.quantity : 0;
    if (currentQty + 1 > product.quantity) {
      return toast(`Only ${product.quantity} of ${product.name} available`, 'danger');
    }
    if (existing) {
      existing.quantity += 1;
    } else {
      cart.push({
        productId: product._id,
        name: product.name,
        price: product.sellingPrice,
        quantity: 1,
        available: product.quantity,
      });
    }
    renderCart();
  }

  function changeQty(productId, delta) {
    const line = cart.find((l) => l.productId === productId);
    if (!line) return;
    const newQty = line.quantity + delta;
    if (newQty <= 0) {
      cart = cart.filter((l) => l.productId !== productId);
    } else if (newQty > line.available) {
      toast(`Only ${line.available} available`, 'danger');
      return;
    } else {
      line.quantity = newQty;
    }
    renderCart();
  }

  function renderCart() {
    const list = document.getElementById('cart-list');
    document.getElementById('cart-empty').classList.toggle('hidden', cart.length > 0);
    list.innerHTML = cart
      .map(
        (line) => `<div class="cart-line" data-id="${line.productId}">
        <div class="info">
          <div class="name">${escapeHtml(line.name)}</div>
          <div class="price">${money(line.price)} each</div>
        </div>
        <div class="qty-stepper">
          <button data-delta="-1">−</button>
          <span>${line.quantity}</span>
          <button data-delta="1">+</button>
        </div>
        <div class="line-total">${money(line.price * line.quantity)}</div>
        <button class="remove" data-remove="${line.productId}">×</button>
      </div>`
      )
      .join('');
    updateTotals();
  }

  document.getElementById('cart-list').addEventListener('click', (e) => {
    const stepBtn = e.target.closest('button[data-delta]');
    const removeBtn = e.target.closest('button[data-remove]');
    const lineEl = e.target.closest('.cart-line');
    if (stepBtn && lineEl) changeQty(lineEl.dataset.id, Number(stepBtn.dataset.delta));
    if (removeBtn) {
      cart = cart.filter((l) => l.productId !== removeBtn.dataset.remove);
      renderCart();
    }
  });

  document.getElementById('clear-cart-btn').addEventListener('click', () => {
    cart = [];
    renderCart();
  });

  function cartTotal() {
    return cart.reduce((sum, l) => sum + l.price * l.quantity, 0);
  }

  const amountPaidInput = document.getElementById('amount-paid');
  function updateTotals() {
    const total = cartTotal();
    document.getElementById('cart-total').textContent = money(total);
    const paid = Number(amountPaidInput.value) || 0;
    const change = paid - total;
    document.getElementById('cart-change').textContent = money(change > 0 ? change : 0);
  }
  amountPaidInput.addEventListener('input', updateTotals);

  // ================= COMPLETE SALE =================
  let lastCompletedSale = null;

  document.getElementById('complete-sale-btn').addEventListener('click', async () => {
    if (cart.length === 0) return toast('Cart is empty', 'danger');
    const total = cartTotal();
    const amountPaid = Number(amountPaidInput.value);
    if (!amountPaidInput.value || amountPaid < total) {
      return toast('Amount paid must cover the total', 'danger');
    }

    const btn = document.getElementById('complete-sale-btn');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Completing…';

    try {
      const { sale } = await Api.post('/api/sales', {
        items: cart.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        amountPaid,
        paymentMethod: document.getElementById('payment-method').value,
      });
      lastCompletedSale = sale;
      showReceipt(sale);
      cart = [];
      renderCart();
      amountPaidInput.value = '';
      searchInput.value = '';
      resultsBox.innerHTML = '';
      document.getElementById('pos-empty').classList.remove('hidden');
    } catch (err) {
      toast(err.message, 'danger');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Complete sale';
    }
  });

  function receiptHtml(sale) {
    const rows = sale.items
      .map(
        (i) => `<tr><td>${escapeHtml(i.name)}</td><td class="numeric">${i.quantity}</td><td class="numeric">${money(i.price * i.quantity)}</td></tr>`
      )
      .join('');
    return `
      <div class="center">
        <strong style="font-size:16px;">${escapeHtml(config.pharmacyName)}</strong><br/>
        <span>Receipt: ${escapeHtml(sale.receiptNumber)}</span><br/>
        <span>${formatDateTime(sale.createdAt)}</span><br/>
        <span>Cashier: ${escapeHtml(sale.cashier.name)}</span>
      </div>
      <div class="rule"></div>
      <table>
        <thead><tr><th>Item</th><th>Qty</th><th>Amt</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="rule"></div>
      <div class="totals-row"><span>TOTAL</span><span>${money(sale.totalAmount)}</span></div>
      <div class="totals-row"><span>PAID</span><span>${money(sale.amountPaid)}</span></div>
      <div class="totals-row"><span>CHANGE</span><span>${money(sale.change)}</span></div>
      <div class="rule"></div>
      <div class="center">Thank you!</div>
    `;
  }

  function showReceipt(sale) {
    document.getElementById('receipt-content').innerHTML = receiptHtml(sale);
    openModal('receipt-modal');
  }

  document.getElementById('print-receipt-btn').addEventListener('click', async () => {
    if (!lastCompletedSale) return;
    try {
      const method = await BtPrinter.printReceipt(lastCompletedSale, config);
      if (method === 'bluetooth') toast('Sent to Bluetooth printer', 'success');
    } catch (err) {
      toast(err.message + ' Falling back to normal printing.', 'danger');
      window.print();
    }
  });

  // ================= MY SALES =================
  async function loadMySales() {
    const range = document.getElementById('my-sales-range').value;
    try {
      const [{ summary }, { sales }] = await Promise.all([
        Api.get(`/api/sales/summary?range=${range}`),
        Api.get(`/api/sales?range=${range}&limit=100`),
      ]);

      document.getElementById('my-sales-summary').innerHTML = [
        { label: 'Total sales', value: money(summary.totalSales) },
        { label: 'Transactions', value: summary.transactions },
        { label: 'Items sold', value: summary.itemsSold },
      ]
        .map(
          (c) => `<div class="label-card"><div class="cap"></div><div class="body">
          <span class="eyebrow">${c.label}</span><div class="figure">${c.value}</div></div></div>`
        )
        .join('');

      document.getElementById('my-sales-body').innerHTML = sales.length
        ? sales
            .map(
              (sale) => `<tr>
            <td class="numeric">${escapeHtml(sale.receiptNumber)}</td>
            <td class="numeric">${sale.items.reduce((n, i) => n + i.quantity, 0)}</td>
            <td class="numeric">${money(sale.totalAmount)}</td>
            <td>${formatDateTime(sale.createdAt)}</td>
            <td><button class="btn btn-ghost btn-sm" data-reprint="${sale._id}">View</button></td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="5" class="text-muted">No sales in this period.</td></tr>`;

      window.__mySales = sales;
    } catch (err) {
      toast(err.message, 'danger');
    }
  }
  document.getElementById('my-sales-range').addEventListener('change', loadMySales);
  document.getElementById('my-sales-body').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-reprint]');
    if (!btn) return;
    const sale = (window.__mySales || []).find((s) => s._id === btn.dataset.reprint);
    if (sale) {
      lastCompletedSale = sale;
      showReceipt(sale);
    }
  });

  // ================= PRINTER =================
  function refreshPrinterStatus() {
    const el = document.getElementById('printer-status');
    if (!BtPrinter.isSupported()) {
      el.textContent = 'Bluetooth not supported in this browser';
      el.className = 'badge badge-muted';
    } else if (BtPrinter.isConnected()) {
      el.textContent = 'Connected';
      el.className = 'badge badge-ok';
    } else {
      el.textContent = 'Not connected';
      el.className = 'badge badge-muted';
    }
  }

  document.getElementById('connect-printer-btn').addEventListener('click', async () => {
    try {
      const name = await BtPrinter.connect();
      toast(`Connected to ${name}`, 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
    refreshPrinterStatus();
  });

  document.getElementById('reconnect-printer-btn').addEventListener('click', async () => {
    try {
      const name = await BtPrinter.reconnect();
      toast(`Reconnected to ${name}`, 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
    refreshPrinterStatus();
  });

  document.getElementById('test-print-btn').addEventListener('click', async () => {
    try {
      await BtPrinter.testPrint();
      toast('Test sent to printer', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ================= SETTINGS =================
  document.getElementById('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('cp-current').value;
    const newPassword = document.getElementById('cp-new').value;
    try {
      await Api.post('/api/auth/change-password', { currentPassword, newPassword });
      toast('Password updated', 'success');
      e.target.reset();
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ================= REALTIME =================
  const socket = connectSocket();
  if (socket) {
    socket.on('product:updated', (product) => {
      // Keep any matching cart line's available-stock ceiling in sync.
      const line = cart.find((l) => l.productId === product._id);
      if (line) line.available = product.quantity;
      if (searchInput.value.trim()) search();
    });
    socket.on('settings:updated', (settings) => {
      Object.assign(config, settings);
      AppConfig.applyBranding(config);
    });
  }

  renderCart();
})();
