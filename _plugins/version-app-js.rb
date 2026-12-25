# frozen_string_literal: true

# Add the theme version to the URL of the theme's `app.min.js`.
#
# The service worker is cache-first and matches on the full URL. Without a
# version, a theme upgrade pairs new HTML with the old cached script, which
# then can't find the "Update" button and leaves the visitor stuck.
Jekyll::Hooks.register [:pages, :documents], :post_render do |doc|
  next unless doc.output_ext == '.html'

  version = Gem::Specification.find_by_name(doc.site.theme.name).version

  doc.output = doc.output.gsub('/app.min.js?baseurl=', "/app.min.js?v=#{version}&baseurl=")
end
