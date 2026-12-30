# Pattaraporn Punya’s portfolio

Use Node.js 22 LTS (22.13 or later) and npm. For everyday development, run this from the repository root.

```sh
npm run dev
```

For a fresh checkout or after a lockfile change, stop the development server first. Run the following as one command so installation finishes before Next.js starts. Running `npm ci` alongside the server removes packages it is using.

```sh
npm ci && npm run typecheck && npm run dev
```

Open http://localhost:3000. For a production build, stop the development server and run:

```sh
npm run build
npm start
```

The home route is in `app/page.tsx`. Shared Walkies design tokens are in `app/globals.css`. Character assets and their integration contract live in `character/`.
For a public deployment set `SITE_URL` to its HTTPS origin before building so sharing image URLs point to the deployed site.

## Deploy to Cloudflare Workers

`npm run build` exports the site as static files to `out/`, and `npm start` serves that folder locally. `wrangler.jsonc` tells Cloudflare to serve `out/` as static assets, with no Worker code. The `myportfolio` Worker builds from this repository with these settings, under **Settings > Build**:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Build variable `SITE_URL` | The site's HTTPS origin, such as `https://myportfolio.<subdomain>.workers.dev` |

Do not use `npx next build` as the build command. It skips the `prebuild` script that copies the character models and work media into `public/`, so they would return 404.

## Character checks

After building the portfolio, run these commands from the repository root.

```sh
npm --prefix character ci
npm --prefix character run build
npm --prefix character run verify
npm --prefix character run hero-check
```

The character build checks the TypeScript sources and scripts before bundling the Vite preview. The interaction checks use Node's native type stripping so Puppeteer can run callbacks in Chrome without external helpers.
