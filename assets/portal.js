'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  let activeToken = '';
  function restoreActiveLocation() {
    history.replaceState(null, '', location.pathname + location.search + (activeToken ? '#token=' + activeToken : ''));
  }
  function showEntry() {
    activeToken = '';
    $('registration-frame').removeAttribute('src');
    $('app-panel').hidden = true;
    $('welcome').hidden = false;
    $('portal-footer').hidden = false;
    $('invite-code').value = '';
    $('access-error').hidden = true;
    restoreActiveLocation();
    $('invite-code').focus();
  }
  function tokenFrom(value) {
    const raw = String(value || '').trim();
    if (/^[a-f0-9]{64}$/.test(raw)) return raw;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:') return '';
      const params = new URLSearchParams(url.hash.slice(1));
      const token = params.get('token') || params.get('invite') || url.searchParams.get('invite') || '';
      return /^[a-f0-9]{64}$/.test(token) ? token : '';
    } catch (_) { return ''; }
  }
  function launch(token) {
    const endpoint = String(window.PARTY_CONFIG && window.PARTY_CONFIG.webAppUrl || '');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint)) {
      $('access-error').textContent = '填寫頁面正在準備中，請稍後再開啟，或聯絡主辦人。';
      $('access-error').hidden = false;
      return;
    }
    const url = endpoint + '?invite=' + encodeURIComponent(token);
    activeToken = token;
    restoreActiveLocation();
    $('access-error').hidden = true;
    $('welcome').hidden = true;
    $('portal-footer').hidden = true;
    $('app-panel').hidden = false;
    $('frame-help').hidden = true;
    $('frame-status').textContent = '正在開啟專屬填寫頁面…';
    $('full-screen-link').href = url;
    $('registration-frame').src = url;
    $('registration-frame').onload = function () {
      $('frame-status').textContent = '請在下方完成回填';
      $('frame-help').hidden = false;
    };
    window.setTimeout(function () { if (!$('app-panel').hidden) $('frame-help').hidden = false; }, 12000);
  }
  $('access-form').addEventListener('submit', function (event) {
    event.preventDefault();
    const token = tokenFrom($('invite-code').value);
    if (!token) {
      $('access-error').textContent = '請貼上完整的專屬連結或64碼填寫代碼。若尚未收到，請向主辦人索取。';
      $('access-error').hidden = false;
      return;
    }
    $('access-error').hidden = true;
    launch(token);
  });
  $('change-code').addEventListener('click', function () {
    if (!window.confirm('離開填寫頁面後，尚未送出的內容將不會保留。確定更換代碼？')) return;
    showEntry();
  });
  function syncLocationInvite() {
    const params = new URLSearchParams(location.hash.slice(1));
    const requested = params.get('token') || params.get('invite') || '';
    if (requested === activeToken) return;
    if (requested && !/^[a-f0-9]{64}$/.test(requested)) {
      if (activeToken) restoreActiveLocation();
      else {
        $('access-error').textContent = '這個填寫連結的格式不完整，請重新複製主辦人提供的連結。';
        $('access-error').hidden = false;
      }
      return;
    }
    if (activeToken && !window.confirm('即將離開目前的填寫頁面，尚未送出的內容將不會保留。確定繼續？')) {
      restoreActiveLocation();
      return;
    }
    if (requested) launch(requested);
    else if (activeToken) showEntry();
  }
  window.addEventListener('hashchange', syncLocationInvite);
  syncLocationInvite();
})();
