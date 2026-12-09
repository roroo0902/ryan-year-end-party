'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  let activeToken = '', launched = false;
  function restoreActiveLocation() {
    history.replaceState(null, '', location.pathname + location.search + (activeToken ? '#token=' + activeToken : ''));
  }
  function launch(token) {
    const endpoint = String(window.PARTY_CONFIG && window.PARTY_CONFIG.webAppUrl || '');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint)) {
      $('portal-error').textContent = '填寫頁面正在準備中，請稍後再開啟，或聯絡主辦人。';
      $('portal-error').hidden = false;
      $('frame-status').textContent = '填寫頁面準備中';
      $('registration-frame').hidden = true;
      return;
    }
    const url = endpoint + (token ? '?invite=' + encodeURIComponent(token) : '');
    activeToken = token;
    launched = true;
    restoreActiveLocation();
    $('portal-error').hidden = true;
    $('registration-frame').hidden = false;
    $('frame-help').hidden = true;
    $('frame-status').textContent = token ? '正在開啟填寫資料…' : '正在開啟姓名選單…';
    $('full-screen-link').href = url;
    $('full-screen-link').hidden = false;
    $('registration-frame').src = url;
    $('registration-frame').onload = function () {
      $('frame-status').textContent = '請選擇自己的姓名，再完成回填';
      $('frame-help').hidden = false;
    };
    window.setTimeout(function () { if (launched) $('frame-help').hidden = false; }, 12000);
  }
  function syncLocationInvite() {
    const params = new URLSearchParams(location.hash.slice(1));
    const raw = params.get('token') || params.get('invite') || '';
    const requested = /^[a-f0-9]{64}$/.test(raw) ? raw : '';
    if (launched && requested === activeToken) { restoreActiveLocation(); return; }
    if (launched && !window.confirm('即將離開目前的填寫頁面，尚未送出的內容將不會保留。確定繼續？')) {
      restoreActiveLocation();
      return;
    }
    launch(requested);
  }
  window.addEventListener('hashchange', syncLocationInvite);
  syncLocationInvite();
})();
