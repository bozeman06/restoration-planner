// Runs last, once every screen is defined.
'use strict';
applyTheme();
boot();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
