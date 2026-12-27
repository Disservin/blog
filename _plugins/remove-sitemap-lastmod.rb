# frozen_string_literal: true

# jekyll-sitemap has no option to omit `<lastmod>`, so strip it after rendering.
Jekyll::Hooks.register :pages, :post_render do |page|
  next unless page.url == '/sitemap.xml'

  page.output = page.output.gsub(%r{\s*<lastmod>.*?</lastmod>}m, '')
end
