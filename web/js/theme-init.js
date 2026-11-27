// 画面のちらつき防止: 保存済みテーマを描画前に適用(localStorage が使えなくても動作する)
try {
  const t = localStorage.getItem('yt-theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) { /* ignore */ }
