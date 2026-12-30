import type { NextConfig } from 'next';
// Cloudflare serves plain files (see wrangler.jsonc), so `next build` exports
// the site to out/ and there is no server to run Next's image optimizer.
export default {
  output: 'export',
  images: { unoptimized: true },
  turbopack: {
    // Shared rig code also runs in character's standalone Vite project.
    // In Next, use the same Three.js instance as React Three Fiber.
    resolveAlias: { three: './app/character/three.ts' },
  },
} satisfies NextConfig;
