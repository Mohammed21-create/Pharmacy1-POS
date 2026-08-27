(async function () {
  const user = Auth.requireRole('admin');
  if (!user) return;

  const config = await AppConfig.get();
  AppConfig.applyBranding(config);
  const money = (v) => formatMoney(v, config.currencySymbol);

  document.getElementById('user-name').textContent = user.name;
  document.getElementById('user-initial').textContent = user.name.charAt(0).toUpperCase();
  // There are two copies of these controls in the markup - one in the desktop
  // sidebar, one in the Settings page (which is what's reachable on phones,
  // since the sidebar is hidden below 860px). Both need wiring up.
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
      AppConfig.applyBranding(config); // re-derive tint shades for the new background
    });
  });

  // ---------- Navigation ----------
  const pages = document.querySelectorAll('.page');
  const navButtons = document.querySelectorAll('.nav-item[data-page]');
  function showPage(name) {
    pages.forEach((p) => p.classList.toggle('active', p.id === `page-${name}`));
    navButtons.forEach((b) => b.classList.toggle('active', b.dataset.page === name));
    if (name === 'dashboard') loadDashboard();
    if (name === 'products') loadProducts();
    if (name === 'sales') loadSales();
    if (name === 'cashiers') loadCashiers();
    if (name === 'audit') loadAuditLogs();
    if (name === 'settings') { loadBranding(); loadBranches(); }
  }
  navButtons.forEach((b) => b.addEventListener('click', () => showPage(b.dataset.page)));

  // ---------- Modal helpers ----------
  function openModal(id) { document.getElementById(id).classList.add('visible'); }
  function closeModal(id) { document.getElementById(id).classList.remove('visible'); }
  document.querySelectorAll('[data-close]').forEach((btn) =>
    btn.addEventListener('click', () => closeModal(btn.dataset.close))
  );
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) =>
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.classList.remove('visible'); })
  );

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  // ================= BRANCHES (shared across pages) =================
  let branchesCache = [];

  async function refreshBranchesCache() {
    try {
      const { branches } = await Api.get('/api/branches');
      branchesCache = branches;
    } catch (err) {
      toast(err.message, 'danger');
    }
    return branchesCache;
  }

  function fillBranchOptions(select, { includeAll = false, onlyActive = false } = {}) {
    const current = select.value;
    const list = onlyActive ? branchesCache.filter((b) => b.active) : branchesCache;
    select.innerHTML =
      (includeAll ? '<option value="">All branches</option>' : '') +
      list.map((b) => `<option value="${b._id}">${escapeHtml(b.name)}</option>`).join('');
    if ([...select.options].some((o) => o.value === current)) select.value = current;
  }

  async function refreshAllBranchSelectors() {
    await refreshBranchesCache();
    fillBranchOptions(document.getElementById('dashboard-branch-filter'), { includeAll: true });
    fillBranchOptions(document.getElementById('product-branch-filter'), { includeAll: true });
    fillBranchOptions(document.getElementById('sales-branch-filter'), { includeAll: true });
    fillBranchOptions(document.getElementById('pf-branch'), { onlyActive: true });
    fillBranchOptions(document.getElementById('cf-branch'), { onlyActive: true });
  }

  // ================= DASHBOARD =================
  function statusBadge(status) {
    if (status === 'out_of_stock') return '<span class="badge badge-out">Out of stock</span>';
    if (status === 'low_stock') return '<span class="badge badge-low">Low stock</span>';
    return '<span class="badge badge-ok">OK</span>';
  }

  async function loadDashboard() {
    const branch = document.getElementById('dashboard-branch-filter').value;
    const params = branch ? `?branch=${branch}` : '';
    let s;
    try {
      s = await Api.get(`/api/dashboard/summary${params}`);
    } catch (err) {
      toast(err.message, 'danger');
      return;
    }

    const cards = [
      { label: 'Total products', value: s.totalProducts, cls: '' },
      { label: 'Total stock', value: s.totalStock, cls: '' },
      { label: "Today's sales", value: money(s.todaySales), cls: 'accent' },
      { label: "Today's profit", value: money(s.todayProfit), cls: 'success' },
      { label: 'Low stock items', value: s.lowStockCount, cls: s.lowStockCount ? 'accent' : '' },
      { label: 'Out of stock items', value: s.outOfStockCount, cls: s.outOfStockCount ? 'danger' : '' },
    ];
    document.getElementById('summary-cards').innerHTML = cards
      .map(
        (c) => `
      <div class="label-card ${c.cls}">
        <div class="cap"></div>
        <div class="body">
          <span class="eyebrow">${escapeHtml(c.label)}</span>
          <div class="figure">${c.value}</div>
        </div>
      </div>`
      )
      .join('');

    const alerts = [...s.outOfStockProducts, ...s.lowStockProducts];
    const alertBody = document.getElementById('stock-alert-body');
    document.getElementById('stock-alert-empty').classList.toggle('hidden', alerts.length > 0);
    alertBody.innerHTML = alerts
      .map(
        (p) => `<tr><td>${escapeHtml(p.name)}</td><td class="numeric">${p.quantity}</td><td class="numeric">${p.minStock}</td><td>${statusBadge(p.stockStatus)}</td></tr>`
      )
      .join('');

    try {
      const { sales } = await Api.get(`/api/sales?range=today&limit=10${branch ? `&branch=${branch}` : ''}`);
      document.getElementById('recent-sales-body').innerHTML = sales.length
        ? sales
            .map(
              (sale) => `<tr>
            <td class="numeric">${escapeHtml(sale.receiptNumber)}</td>
            <td>${escapeHtml(sale.cashier.name)}</td>
            <td class="numeric">${sale.items.reduce((n, i) => n + i.quantity, 0)}</td>
            <td class="numeric">${money(sale.totalAmount)}</td>
            <td class="numeric text-success">${money(sale.profit)}</td>
            <td>${formatDateTime(sale.createdAt)}</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="6" class="text-muted">No sales yet today.</td></tr>`;
    } catch (err) {
      toast(err.message, 'danger');
    }
  }
  document.getElementById('dashboard-branch-filter').addEventListener('change', loadDashboard);

  // ================= PRODUCTS =================
  let productsCache = [];

  function expiryBadge(status) {
    if (status === 'expired') return '<span class="badge badge-out">Expired</span>';
    if (status === 'expiring_soon') return '<span class="badge badge-low">Soon</span>';
    return '';
  }

  async function loadProducts() {
    const search = document.getElementById('product-search').value.trim();
    const status = document.getElementById('product-status-filter').value;
    const branch = document.getElementById('product-branch-filter').value;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (branch) params.set('branch', branch);

    try {
      const { products } = await Api.get(`/api/products?${params.toString()}`);
      productsCache = products;
      renderProducts(products);
    } catch (err) {
      toast(err.message, 'danger');
    }
  }

  function renderProducts(products) {
    const body = document.getElementById('products-body');
    document.getElementById('products-empty').classList.toggle('hidden', products.length > 0);
    body.innerHTML = products
      .map(
        (p) => `<tr>
        <td>${escapeHtml(p.name)}</td>
        <td>${escapeHtml(p.branch?.name || '—')}</td>
        <td>${escapeHtml(p.category || '')}</td>
        <td class="numeric">${escapeHtml(p.barcode || '—')}</td>
        <td class="numeric">${money(p.costPrice)}</td>
        <td class="numeric">${money(p.sellingPrice)}</td>
        <td class="numeric">${p.quantity}</td>
        <td>${p.expiryDate ? new Date(p.expiryDate).toLocaleDateString() : '—'} ${expiryBadge(p.expiryStatus)}</td>
        <td>${statusBadge(p.stockStatus)}</td>
        <td>
          <div class="flex gap-2">
            <button class="btn btn-ghost btn-sm" data-action="barcode" data-id="${p._id}">Barcode</button>
            <button class="btn btn-ghost btn-sm" data-action="restock" data-id="${p._id}">Restock</button>
            <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${p._id}">Edit</button>
            <button class="btn btn-danger btn-sm" data-action="delete" data-id="${p._id}">Delete</button>
          </div>
        </td>
      </tr>`
      )
      .join('');
  }

  document.getElementById('product-search').addEventListener('input', debounce(loadProducts, 300));
  document.getElementById('product-status-filter').addEventListener('change', loadProducts);
  document.getElementById('product-branch-filter').addEventListener('change', loadProducts);

  document.getElementById('products-body').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const product = productsCache.find((p) => p._id === btn.dataset.id);
    if (!product) return;

    if (btn.dataset.action === 'edit') openProductModal(product);
    if (btn.dataset.action === 'restock') openRestockModal(product);
    if (btn.dataset.action === 'barcode') openBarcodeModal(product);
    if (btn.dataset.action === 'delete') {
      if (!confirm(`Delete "${product.name}"? This cannot be undone.`)) return;
      try {
        await Api.del(`/api/products/${product._id}`);
        toast('Product deleted', 'success');
        loadProducts();
      } catch (err) {
        toast(err.message, 'danger');
      }
    }
  });

  function openProductModal(product) {
    document.getElementById('product-modal-title').textContent = product ? 'Edit product' : 'Add product';
    document.getElementById('pf-id').value = product?._id || '';
    // New products only go to active branches; editing keeps showing the
    // product's current branch even if it was disabled afterward.
    fillBranchOptions(document.getElementById('pf-branch'), { onlyActive: !product });
    if (product?.branch) document.getElementById('pf-branch').value = product.branch._id || product.branch;
    document.getElementById('pf-name').value = product?.name || '';
    document.getElementById('pf-category').value = product?.category || '';
    document.getElementById('pf-barcode').value = product?.barcode || '';
    document.getElementById('pf-cost').value = product?.costPrice ?? '';
    document.getElementById('pf-price').value = product?.sellingPrice ?? '';
    document.getElementById('pf-quantity').value = product?.quantity ?? '';
    document.getElementById('pf-minstock').value = product?.minStock ?? 5;
    document.getElementById('pf-expiry').value = product?.expiryDate ? product.expiryDate.substring(0, 10) : '';
    openModal('product-modal');
  }
  document.getElementById('add-product-btn').addEventListener('click', () => {
    if (!branchesCache.length) return toast('Add a branch first, in Settings.', 'danger');
    openProductModal(null);
  });

  document.getElementById('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('pf-id').value;
    const payload = {
      branch: document.getElementById('pf-branch').value,
      name: document.getElementById('pf-name').value.trim(),
      category: document.getElementById('pf-category').value.trim(),
      barcode: document.getElementById('pf-barcode').value.trim() || undefined,
      costPrice: Number(document.getElementById('pf-cost').value),
      sellingPrice: Number(document.getElementById('pf-price').value),
      quantity: Number(document.getElementById('pf-quantity').value),
      minStock: Number(document.getElementById('pf-minstock').value),
      expiryDate: document.getElementById('pf-expiry').value || undefined,
    };
    try {
      if (id) await Api.put(`/api/products/${id}`, payload);
      else await Api.post('/api/products', payload);
      toast('Product saved', 'success');
      closeModal('product-modal');
      loadProducts();
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  function openRestockModal(product) {
    document.getElementById('restock-product-name').textContent = product.name;
    document.getElementById('rf-id').value = product._id;
    document.getElementById('rf-amount').value = '';
    openModal('restock-modal');
  }
  document.getElementById('restock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('rf-id').value;
    const amount = Number(document.getElementById('rf-amount').value);
    try {
      await Api.post(`/api/products/${id}/restock`, { amount });
      toast('Stock updated', 'success');
      closeModal('restock-modal');
      loadProducts();
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ---- Barcode label preview/print (JsBarcode renders Code128 for any code,
  // whether it's a real manufacturer barcode or one the system generated) ----
  function openBarcodeModal(product) {
    const content = document.getElementById('barcode-label-content');
    content.innerHTML = `
      <div class="pharmacy-name">${escapeHtml(config.pharmacyName)}</div>
      <div class="product-name">${escapeHtml(product.name)}</div>
      <svg id="barcode-svg"></svg>
      <div class="price">${money(product.sellingPrice)}</div>
    `;
    try {
      JsBarcode('#barcode-svg', product.barcode || 'NOCODE', {
        format: 'CODE128',
        displayValue: true,
        fontSize: 14,
        height: 60,
        margin: 8,
      });
    } catch {
      content.innerHTML += '<p class="text-danger" style="margin-top:8px;">Could not render this barcode.</p>';
    }
    openModal('barcode-modal');
  }
  document.getElementById('print-barcode-btn').addEventListener('click', () => window.print());

  // ================= SALES =================
  async function populateCashierFilter() {
    try {
      const branch = document.getElementById('sales-branch-filter').value;
      const { cashiers } = await Api.get(`/api/cashiers${branch ? `?branch=${branch}` : ''}`);
      const select = document.getElementById('sales-cashier-filter');
      const current = select.value;
      select.innerHTML =
        '<option value="">All cashiers</option>' +
        cashiers.map((c) => `<option value="${c._id}">${escapeHtml(c.name)}</option>`).join('');
      if ([...select.options].some((o) => o.value === current)) select.value = current;
    } catch {
      /* non-fatal */
    }
  }

  async function loadSales() {
    const range = document.getElementById('sales-range').value;
    const cashierId = document.getElementById('sales-cashier-filter').value;
    const branch = document.getElementById('sales-branch-filter').value;
    const params = new URLSearchParams({ range });
    if (cashierId) params.set('cashierId', cashierId);
    if (branch) params.set('branch', branch);

    try {
      const [{ summary }, { sales }] = await Promise.all([
        Api.get(`/api/sales/summary?${params.toString()}`),
        Api.get(`/api/sales?${params.toString()}&limit=200`),
      ]);

      document.getElementById('sales-summary-cards').innerHTML = [
        { label: 'Total sales', value: money(summary.totalSales) },
        { label: 'Items sold', value: summary.itemsSold },
        { label: 'Money received', value: money(summary.totalMoneyReceived), cls: 'accent' },
        { label: 'Profit', value: money(summary.totalProfit), cls: 'success' },
      ]
        .map(
          (c) => `<div class="label-card ${c.cls || ''}"><div class="cap"></div><div class="body">
          <span class="eyebrow">${c.label}</span><div class="figure">${c.value}</div></div></div>`
        )
        .join('');

      document.getElementById('sales-body').innerHTML = sales.length
        ? sales
            .map(
              (sale) => `<tr>
            <td class="numeric">${escapeHtml(sale.receiptNumber)}</td>
            <td>${escapeHtml(sale.cashier.name)}</td>
            <td class="numeric">${sale.items.reduce((n, i) => n + i.quantity, 0)}</td>
            <td class="numeric">${money(sale.totalAmount)}</td>
            <td class="numeric">${money(sale.amountPaid)}</td>
            <td class="numeric">${money(sale.change)}</td>
            <td class="numeric text-success">${money(sale.profit)}</td>
            <td>${formatDateTime(sale.createdAt)}</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="8" class="text-muted">No transactions in this period.</td></tr>`;
    } catch (err) {
      toast(err.message, 'danger');
    }
  }
  document.getElementById('sales-range').addEventListener('change', loadSales);
  document.getElementById('sales-cashier-filter').addEventListener('change', loadSales);
  document.getElementById('sales-branch-filter').addEventListener('change', () => { populateCashierFilter(); loadSales(); });

  // ================= CASHIERS =================
  let cashiersCache = [];

  async function loadCashiers() {
    try {
      const { cashiers } = await Api.get('/api/cashiers');
      cashiersCache = cashiers;
      document.getElementById('cashiers-body').innerHTML = cashiers
        .map(
          (c) => `<tr>
          <td>${escapeHtml(c.name)}</td>
          <td class="numeric">${escapeHtml(c.username)}</td>
          <td>${escapeHtml(c.branch?.name || '—')}</td>
          <td>${c.active ? '<span class="badge badge-ok">Active</span>' : '<span class="badge badge-muted">Disabled</span>'}</td>
          <td>${c.lastLoginAt ? formatDateTime(c.lastLoginAt) : 'Never'}</td>
          <td>
            <div class="flex gap-2">
              <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${c._id}">Edit</button>
              <button class="btn btn-ghost btn-sm" data-action="reset" data-id="${c._id}">Reset password</button>
              <button class="btn ${c.active ? 'btn-danger' : 'btn-accent'} btn-sm" data-action="toggle" data-id="${c._id}">${c.active ? 'Disable' : 'Enable'}</button>
            </div>
          </td>
        </tr>`
        )
        .join('');
    } catch (err) {
      toast(err.message, 'danger');
    }
  }

  document.getElementById('cashiers-body').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const cashier = cashiersCache.find((c) => c._id === btn.dataset.id);
    if (!cashier) return;

    if (btn.dataset.action === 'edit') openCashierModal(cashier);
    if (btn.dataset.action === 'reset') {
      document.getElementById('rp-id').value = cashier._id;
      document.getElementById('rp-password').value = '';
      openModal('reset-password-modal');
    }
    if (btn.dataset.action === 'toggle') {
      try {
        await Api.put(`/api/cashiers/${cashier._id}/status`, { active: !cashier.active });
        toast(cashier.active ? 'Cashier disabled' : 'Cashier enabled', 'success');
        loadCashiers();
      } catch (err) {
        toast(err.message, 'danger');
      }
    }
  });

  function openCashierModal(cashier) {
    document.getElementById('cashier-modal-title').textContent = cashier ? 'Edit cashier' : 'Add cashier';
    document.getElementById('cf-id').value = cashier?._id || '';
    // New cashiers only go to active branches; editing keeps showing the
    // cashier's current branch even if it was disabled afterward.
    fillBranchOptions(document.getElementById('cf-branch'), { onlyActive: !cashier });
    if (cashier?.branch) document.getElementById('cf-branch').value = cashier.branch._id || cashier.branch;
    document.getElementById('cf-name').value = cashier?.name || '';
    document.getElementById('cf-username').value = cashier?.username || '';
    document.getElementById('cf-password').value = '';
    document.getElementById('cf-password-field').classList.toggle('hidden', !!cashier);
    openModal('cashier-modal');
  }
  document.getElementById('add-cashier-btn').addEventListener('click', () => {
    if (!branchesCache.length) return toast('Add a branch first, in Settings.', 'danger');
    openCashierModal(null);
  });

  document.getElementById('cashier-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('cf-id').value;
    const name = document.getElementById('cf-name').value.trim();
    const username = document.getElementById('cf-username').value.trim();
    const password = document.getElementById('cf-password').value;
    const branch = document.getElementById('cf-branch').value;
    try {
      if (id) await Api.put(`/api/cashiers/${id}`, { name, username, branch });
      else await Api.post('/api/cashiers', { name, username, password, branch });
      toast('Cashier saved', 'success');
      closeModal('cashier-modal');
      loadCashiers();
      populateCashierFilter();
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  document.getElementById('reset-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('rp-id').value;
    const newPassword = document.getElementById('rp-password').value;
    try {
      await Api.post(`/api/cashiers/${id}/reset-password`, { newPassword });
      toast('Password reset', 'success');
      closeModal('reset-password-modal');
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ================= AUDIT LOGS =================
  async function loadAuditLogs() {
    try {
      const { logs } = await Api.get('/api/audit-logs?limit=150');
      document.getElementById('audit-body').innerHTML = logs.length
        ? logs
            .map(
              (log) => `<tr>
            <td>${formatDateTime(log.createdAt)}</td>
            <td>${escapeHtml(log.user.name)}</td>
            <td class="numeric">${escapeHtml(log.action)}</td>
            <td>${escapeHtml(log.description)}</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="4" class="text-muted">No activity recorded yet.</td></tr>`;
    } catch (err) {
      toast(err.message, 'danger');
    }
  }

  // ================= SETTINGS: BRANDING =================
  function renderLogoPreview(dataUrl) {
    const preview = document.getElementById('logo-preview');
    preview.innerHTML = dataUrl ? `<img src="${dataUrl}" alt="Logo" />` : 'No logo';
  }

  let pendingLogoDataUrl; // undefined = unchanged, '' = removed, string = new upload

  async function loadBranding() {
    pendingLogoDataUrl = undefined;
    document.getElementById('bf-name').value = config.pharmacyName;
    document.getElementById('bf-currency').value = config.currencySymbol;
    document.getElementById('bf-primary-color').value = config.primaryColor;
    document.getElementById('bf-primary-color-text').value = config.primaryColor;
    document.getElementById('bf-accent-color').value = config.accentColor;
    document.getElementById('bf-accent-color-text').value = config.accentColor;
    renderLogoPreview(config.logoDataUrl);
  }

  // Keep the color swatch and the hex text field in sync with each other.
  function linkColorInputs(colorId, textId) {
    const colorInput = document.getElementById(colorId);
    const textInput = document.getElementById(textId);
    colorInput.addEventListener('input', () => { textInput.value = colorInput.value; });
    textInput.addEventListener('input', () => {
      if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(textInput.value)) colorInput.value = textInput.value;
    });
  }
  linkColorInputs('bf-primary-color', 'bf-primary-color-text');
  linkColorInputs('bf-accent-color', 'bf-accent-color-text');

  const MAX_LOGO_BYTES = 250 * 1024;
  document.getElementById('bf-logo-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      toast('Logo is too large - please use a file under 250KB', 'danger');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingLogoDataUrl = reader.result;
      renderLogoPreview(pendingLogoDataUrl);
    };
    reader.readAsDataURL(file);
  });
  document.getElementById('bf-remove-logo').addEventListener('click', () => {
    pendingLogoDataUrl = '';
    renderLogoPreview('');
    document.getElementById('bf-logo-file').value = '';
  });

  document.getElementById('branding-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      pharmacyName: document.getElementById('bf-name').value.trim(),
      currencySymbol: document.getElementById('bf-currency').value.trim(),
      primaryColor: document.getElementById('bf-primary-color-text').value.trim(),
      accentColor: document.getElementById('bf-accent-color-text').value.trim(),
    };
    if (pendingLogoDataUrl !== undefined) payload.logoDataUrl = pendingLogoDataUrl;

    try {
      const { settings } = await Api.put('/api/settings', payload);
      Object.assign(config, settings);
      AppConfig.applyBranding(config);
      toast('Branding updated', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ================= SETTINGS: BRANCHES =================
  async function loadBranches() {
    await refreshAllBranchSelectors();
    document.getElementById('branches-body').innerHTML = branchesCache.length
      ? branchesCache
          .map(
            (b) => `<tr>
          <td>${escapeHtml(b.name)}</td>
          <td>${escapeHtml(b.address || '—')}</td>
          <td>${b.active ? '<span class="badge badge-ok">Active</span>' : '<span class="badge badge-muted">Disabled</span>'}</td>
          <td>
            <div class="flex gap-2">
              <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${b._id}">Edit</button>
              <button class="btn ${b.active ? 'btn-danger' : 'btn-accent'} btn-sm" data-action="toggle" data-id="${b._id}">${b.active ? 'Disable' : 'Enable'}</button>
            </div>
          </td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="4" class="text-muted">No branches yet - add one to get started.</td></tr>`;
  }

  function openBranchModal(branch) {
    document.getElementById('branch-modal-title').textContent = branch ? 'Edit branch' : 'Add branch';
    document.getElementById('bf-id').value = branch?._id || '';
    document.getElementById('bf-branch-name').value = branch?.name || '';
    document.getElementById('bf-branch-address').value = branch?.address || '';
    openModal('branch-modal');
  }
  document.getElementById('add-branch-btn').addEventListener('click', () => openBranchModal(null));

  document.getElementById('branches-body').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const branch = branchesCache.find((b) => b._id === btn.dataset.id);
    if (!branch) return;

    if (btn.dataset.action === 'edit') openBranchModal(branch);
    if (btn.dataset.action === 'toggle') {
      try {
        await Api.put(`/api/branches/${branch._id}/status`, { active: !branch.active });
        toast(branch.active ? 'Branch disabled' : 'Branch enabled', 'success');
        loadBranches();
      } catch (err) {
        toast(err.message, 'danger');
      }
    }
  });

  document.getElementById('branch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('bf-id').value;
    const name = document.getElementById('bf-branch-name').value.trim();
    const address = document.getElementById('bf-branch-address').value.trim();
    try {
      if (id) await Api.put(`/api/branches/${id}`, { name, address });
      else await Api.post('/api/branches', { name, address });
      toast('Branch saved', 'success');
      closeModal('branch-modal');
      loadBranches();
    } catch (err) {
      toast(err.message, 'danger');
    }
  });

  // ================= SETTINGS: PASSWORD =================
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

  // ---------- Realtime updates ----------
  const socket = connectSocket();
  if (socket) {
    socket.on('sale:created', () => {
      toast('New sale recorded', 'success');
      if (document.getElementById('page-dashboard').classList.contains('active')) loadDashboard();
      if (document.getElementById('page-sales').classList.contains('active')) loadSales();
    });
    socket.on('product:updated', () => {
      if (document.getElementById('page-products').classList.contains('active')) loadProducts();
      if (document.getElementById('page-dashboard').classList.contains('active')) loadDashboard();
    });
    socket.on('product:created', () => {
      if (document.getElementById('page-products').classList.contains('active')) loadProducts();
    });
    socket.on('product:deleted', () => {
      if (document.getElementById('page-products').classList.contains('active')) loadProducts();
    });
    socket.on('stock:alert', (product) => {
      toast(`Low stock: ${product.name} (${product.quantity} left)`, 'danger');
    });
    socket.on('settings:updated', (settings) => {
      Object.assign(config, settings);
      AppConfig.applyBranding(config);
      if (document.getElementById('page-settings').classList.contains('active')) loadBranding();
    });
  }

  // ---------- Initial load ----------
  await refreshAllBranchSelectors();
  populateCashierFilter();
  loadDashboard();
})();
