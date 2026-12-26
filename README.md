# Pattaraporn Punya’s portfolio

Use Node.js 22 LTS and npm. From the repository root:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For a production build, stop the development server and run:

```sh
npm run build
npm start
```

The home route is in `app/page.js`. Shared Walkies design tokens are in `app/globals.css`. Character assets and their integration contract live in `character/`.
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
