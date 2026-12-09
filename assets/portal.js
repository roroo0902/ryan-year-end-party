'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  let lastDestination = '';
  function openForm() {
    const endpoint = String(window.PARTY_CONFIG && window.PARTY_CONFIG.webAppUrl || '');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint)) {
      $('entry-status').textContent = '填寫頁面準備中';
      $('entry-spinner').hidden = true;
      $('entry-help').hidden = true;
      $('open-form-link').hidden = true;
      $('portal-error').textContent = '目前尚未設定有效的填寫網址，請稍後再開啟，或聯絡主辦人。';
      $('portal-error').hidden = false;
      return;
    }
    const params = new URLSearchParams(location.hash.slice(1));
    const raw = params.get('token') || params.get('invite') || '';
    const token = /^[a-f0-9]{64}$/.test(raw) ? raw : '';
    const destination = endpoint + (token ? '?invite=' + encodeURIComponent(token) : '');
    $('open-form-link').href = destination;
    $('open-form-link').hidden = false;
    $('portal-error').hidden = true;
    if (destination === lastDestination) return;
    lastDestination = destination;
    try {
      location.replace(destination);
    } catch (_) {
      $('entry-spinner').hidden = true;
      $('entry-status').textContent = '請開啟填寫頁面';
      $('entry-help').textContent = '瀏覽器未自動開啟，請點「開啟填寫表」繼續。';
    }
  }
  window.addEventListener('hashchange', openForm);
  openForm();
})();
