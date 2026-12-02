/* =========================================================================
   PWA：Service Worker 註冊、版本更新提示、安裝按鈕、離線狀態提示
   ========================================================================= */
(function () {
  'use strict';

  const toast = (msg, opts) => (window.PB3D && window.PB3D.toast ? window.PB3D.toast(msg, opts) : null);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSecure = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';

  // ---------- 1. Service Worker ----------
  if ('serviceWorker' in navigator && isSecure) {
    const hadController = !!navigator.serviceWorker.controller;

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);

        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state !== 'installed') return;
            if (navigator.serviceWorker.controller) {
              promptUpdate(worker);
            } else {
              toast('✅ 已完成離線快取，沒有網路也能開啟本教學館');
            }
          });
        });

        // 每小時檢查一次新版本（App 長時間開著時）
        setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      }).catch((err) => console.warn('[PWA] Service Worker 註冊失敗：', err));

      // 新版 SW 接管後重新整理（首次安裝不重整）
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        location.reload();
      });
    });
  }

  function promptUpdate(worker) {
    toast('🔄 教學館有新版本可用', {
      action: '立即更新',
      duration: 0,
      onAction: () => worker.postMessage({ type: 'SKIP_WAITING' })
    });
  }

  // ---------- 2. 安裝按鈕 ----------
  const installBtn = document.getElementById('btn-install');
  let deferredPrompt = null;

  const showInstall = (show) => {
    if (!installBtn) return;
    installBtn.classList.toggle('hidden', !show);
    installBtn.classList.toggle('flex', show);
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!isStandalone) showInstall(true);
  });

  if (isIOS && !isStandalone) showInstall(true);

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice.catch(() => null);
        deferredPrompt = null;
        showInstall(false);
        if (choice && choice.outcome === 'accepted') toast('✅ 正在安裝到您的裝置…');
      } else if (isIOS) {
        toast('在 Safari 點選下方「分享」按鈕 ⬆️，再選擇「加入主畫面」即可安裝', { duration: 8000 });
      } else {
        toast('請使用瀏覽器選單中的「安裝應用程式」或「加到主畫面」', { duration: 6000 });
      }
    });
  }

  window.addEventListener('appinstalled', () => {
    showInstall(false);
    toast('🎉 安裝完成！可以從主畫面直接開啟');
  });

  // ---------- 3. 連線狀態 ----------
  window.addEventListener('offline', () => toast('📴 目前離線：已改用快取內容，語音與 3D 仍可使用'));
  window.addEventListener('online', () => toast('🌐 已恢復網路連線'));
})();
