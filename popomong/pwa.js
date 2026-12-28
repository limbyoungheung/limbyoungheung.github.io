/* 서비스워커 등록 — 오프라인 실행 + 홈 화면(스탠드얼론) 설치 지원 */
(function () {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  window.addEventListener('load', function () {
    try {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
    } catch (e) {}
  });
})();
