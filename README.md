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
