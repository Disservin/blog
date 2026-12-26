# frozen_string_literal: true

# With the PWA disabled, returning visitors still have the old cache-first
# service worker and would keep seeing stale pages. Serve a worker at the same
# URL that clears its caches and unregisters itself. Do not delete this file
# just because the PWA is off: a missing sw.min.js leaves the old worker alive.
Jekyll::Hooks.register :site, :post_write do |site|
  next if site.config.dig('pwa', 'enabled')

  File.write(site.in_dest_dir('sw.min.js'), <<~'JS')
    self.addEventListener('install', () => self.skipWaiting());
    self.addEventListener('activate', event => {
      event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter(key => key.startsWith('chirpy-')).map(key => caches.delete(key))
        );
        await self.registration.unregister();
      })());
    });
  JS
end
