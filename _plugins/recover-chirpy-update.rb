# frozen_string_literal: true

# Cached HTML can still request the unversioned script. Let Chirpy's normal
# activation clear that cache even when the old Update button handler failed.
Jekyll::Hooks.register :site, :post_write do |site|
  next unless site.config.dig('pwa', 'enabled')

  worker = site.in_dest_dir('sw.min.js')
  next unless File.file?(worker)

  recovery = <<~'JS'

    // Recover visitors with Chirpy's legacy notification selector.
    self.addEventListener('install', event => {
      event.waitUntil((async () => {
        const scope = new URL(self.registration.scope);
        const app = new URL('app.min.js', scope);
        app.search = '?baseurl=' + scope.pathname.slice(0, -1) + '&register=true';
        const cached = await caches.match(app.href);
        if (cached && (await cached.text()).includes('.toast-body>button')) {
          await self.skipWaiting();
        }
      })().catch(error => console.warn('Chirpy update check failed', error)));
    });
  JS

  File.open(worker, 'a') { |file| file.write(recovery) } unless File.read(worker).include?(recovery)
end
