// Cloudflare serves plain files (see wrangler.jsonc), so `next build` exports
// the site to out/ and there is no server to run Next's image optimizer.
export default {
  output: 'export',
  images: { unoptimized: true },
};
