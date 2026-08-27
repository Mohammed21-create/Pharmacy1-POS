/* global window, localStorage, fetch, document */

const Auth = {
  TOKEN_KEY: 'pharmacy_pos_token',
  USER_KEY: 'pharmacy_pos_user',

  getToken() {
    return localStorage.getItem(Auth.TOKEN_KEY);
  },
  getUser() {
    try {
      return JSON.parse(localStorage.getItem(Auth.USER_KEY) || 'null');
    } catch {
      return null;
    }
  },
  setSession(token, user) {
    localStorage.setItem(Auth.TOKEN_KEY, token);
    localStorage.setItem(Auth.USER_KEY, JSON.stringify(user));
  },
  clearSession() {
    localStorage.removeItem(Auth.TOKEN_KEY);
    localStorage.removeItem(Auth.USER_KEY);
  },
  /** Redirects to login unless a valid session with the right role exists. */
  requireRole(role) {
    const token = Auth.getToken();
    const user = Auth.getUser();
    if (!token || !user || user.role !== role) {
      window.location.href = '/login.html';
      return null;
    }
    return user;
  },
  async logout() {
    try {
      await Api.post('/api/auth/logout', {});
    } catch {
      /* best-effort - proceed to clear the session regardless */
    }
    Auth.clearSession();
    window.location.href = '/login.html';
  },
};

const Api = {
  async request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const token = Auth.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let response;
    try {
      response = await fetch(path, { ...options, headers });
    } catch (err) {
      throw new Error('Could not reach the server. Check your connection.');
    }

    if (response.status === 401) {
      Auth.clearSession();
      window.location.href = '/login.html';
      throw new Error('Session expired');
    }

    const isJson = response.headers.get('content-type')?.includes('application/json');
    const data = isJson ? await response.json().catch(() => ({})) : null;

    if (!response.ok) {
      throw new Error((data && data.message) || `Request failed (${response.status})`);
    }
    return data;
  },
  get(path) {
    return Api.request(path, { method: 'GET' });
  },
  post(path, body) {
    return Api.request(path, { method: 'POST', body: JSON.stringify(body || {}) });
  },
  put(path, body) {
    return Api.request(path, { method: 'PUT', body: JSON.stringify(body || {}) });
  },
  del(path) {
    return Api.request(path, { method: 'DELETE' });
  },
};

/** Simple toast notification stack, created lazily on first use. */
function toast(message, type = 'default') {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    document.body.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

/**
 * Light/dark mode. The <head> of every page also runs a tiny inline copy of
 * `get()` before first paint (see the html files) so the correct theme is
 * already set before anything renders - this object handles switching it
 * afterwards and keeping the choice in sync across tabs.
 */
const Theme = {
  KEY: 'pharmacy_pos_theme',
  get() {
    return localStorage.getItem(Theme.KEY) || 'light';
  },
  apply(theme) {
    document.documentElement.setAttribute('data-theme', theme);
  },
  init() {
    Theme.apply(Theme.get());
  },
  toggle() {
    const next = Theme.get() === 'dark' ? 'light' : 'dark';
    localStorage.setItem(Theme.KEY, next);
    Theme.apply(next);
    return next;
  },
};

// ---- Small color helpers used to derive shades from the admin's brand color ----
function hexToRgb(hex) {
  let h = (hex || '#10514f').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const num = parseInt(h, 16) || 0;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}
function rgbToHex({ r, g, b }) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('');
}
/** percent < 0 darkens toward black, percent > 0 lightens toward white. */
function shade(hex, percent) {
  const { r, g, b } = hexToRgb(hex);
  const target = percent < 0 ? 0 : 255;
  const p = Math.abs(percent);
  return rgbToHex({ r: r + (target - r) * p, g: g + (target - g) * p, b: b + (target - b) * p });
}

/** App-wide branding/config (pharmacy name, currency, colors, logo). */
const AppConfig = {
  _cache: null,
  async get() {
    if (AppConfig._cache) return AppConfig._cache;
    try {
      const { settings } = await Api.get('/api/settings');
      AppConfig._cache = settings;
    } catch {
      AppConfig._cache = {
        pharmacyName: 'Pharmacy',
        currencySymbol: '$',
        primaryColor: '#10514f',
        accentColor: '#c08a2e',
        logoDataUrl: '',
      };
    }
    return AppConfig._cache;
  },
  /** Pushes the brand colors into CSS variables so every page re-themes instantly. */
  applyBranding(settings) {
    const root = document.documentElement.style;
    root.setProperty('--color-primary', settings.primaryColor);
    root.setProperty('--color-primary-dark', shade(settings.primaryColor, -0.32));
    root.setProperty('--color-primary-tint', shade(settings.primaryColor, 0.85));
    root.setProperty('--color-accent', settings.accentColor);
    root.setProperty('--color-accent-tint', shade(settings.accentColor, 0.82));

    document.querySelectorAll('[data-brand-name]').forEach((el) => {
      el.textContent = settings.pharmacyName;
    });
    document.querySelectorAll('[data-brand-logo]').forEach((el) => {
      if (settings.logoDataUrl) {
        el.innerHTML = `<img src="${settings.logoDataUrl}" alt="${escapeHtml(settings.pharmacyName)}" />`;
      } else {
        el.textContent = 'Rx';
      }
    });
  },
};

function formatMoney(amount, symbol = '') {
  const value = Number(amount || 0).toFixed(2);
  return symbol ? `${symbol}${value}` : value;
}

function formatDateTime(value) {
  const d = new Date(value);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

Theme.init();
