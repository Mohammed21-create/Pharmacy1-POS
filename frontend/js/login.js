(async function () {
  // If already signed in, skip straight to the right screen.
  const existingUser = Auth.getUser();
  if (Auth.getToken() && existingUser) {
    window.location.href = existingUser.role === 'admin' ? '/admin.html' : '/cashier.html';
    return;
  }

  const config = await AppConfig.get();
  AppConfig.applyBranding(config);

  // Theme toggle
  const themeBtn = document.getElementById('theme-toggle-btn');
  const themeLabel = document.getElementById('theme-toggle-label');
  function syncThemeLabel() {
    themeLabel.textContent = Theme.get() === 'dark' ? 'Dark' : 'Light';
  }
  syncThemeLabel();
  themeBtn.addEventListener('click', () => {
    Theme.toggle();
    syncThemeLabel();
  });

  const form = document.getElementById('login-form');
  const errorBox = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.classList.remove('visible');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Signing in…';

    try {
      const username = document.getElementById('username').value.trim();
      const password = document.getElementById('password').value;
      const data = await Api.post('/api/auth/login', { username, password });
      Auth.setSession(data.token, data.user);
      window.location.href = data.user.role === 'admin' ? '/admin.html' : '/cashier.html';
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.classList.add('visible');
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {});
  }
})();
