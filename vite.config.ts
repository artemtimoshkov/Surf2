/**
 * Link previews need the full address of the picture, so tell the build where
 * the game will live:  SITE_URL=https://example.com npm run build
 * (Vercel fills in its own address by itself.) Without one, everything still
 * works, but some apps will show a shared link without its picture.
 */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const vercel = env.VERCEL_PROJECT_PRODUCTION_URL;
const site = (env.SITE_URL ?? (vercel ? `https://${vercel}` : '')).replace(/\/$/, '');

export default {
  base: './', // relative paths, so dist/ works from any folder
  plugins: [
    {
      name: 'site-url',
      transformIndexHtml: (html: string) =>
        html
          .replaceAll('%SITE_URL%', site || '.')
          .replace(/^.*property="og:url".*\n/m, (line) => (site ? line : '')),
    },
  ],
};
