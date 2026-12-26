// Runs last, once every screen is defined.
'use strict';
applyTheme();
boot();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
// After an update, the open window still runs the old code until it is reloaded.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => toast('An update is ready.', 'Reload', () => location.reload()), { once: true });
