import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Support both explicit VITE_SUPABASE_* and Vercel's Supabase integration public variables.
  // Never read or expose SUPABASE_SERVICE_ROLE_KEY, SUPABASE_SECRET_KEY, or POSTGRES_* here.
  const publicSupabaseUrl = (
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  ).trim();

  const publicSupabaseAnonKey = (
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();

  const publicGoogleMapsKey = (
    env.VITE_GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();

  const publicAdSensePublisherId = (
    env.VITE_ADSENSE_PUBLISHER_ID ||
    env.ADSENSE_PUBLISHER_ID ||
    process.env.VITE_ADSENSE_PUBLISHER_ID ||
    process.env.ADSENSE_PUBLISHER_ID ||
    ''
  ).trim();
  const hasValidAdSenseId = /^ca-pub-\d{10,20}$/.test(publicAdSensePublisherId);

  const adSenseSlotHome = (env.VITE_ADSENSE_SLOT_HOME || process.env.VITE_ADSENSE_SLOT_HOME || '').trim();
  const adSenseSlotSearch = (env.VITE_ADSENSE_SLOT_SEARCH || process.env.VITE_ADSENSE_SLOT_SEARCH || '').trim();
  const adSenseSlotInfo = (env.VITE_ADSENSE_SLOT_INFO || process.env.VITE_ADSENSE_SLOT_INFO || '').trim();
  const adSenseSlotFooter = (env.VITE_ADSENSE_SLOT_FOOTER || process.env.VITE_ADSENSE_SLOT_FOOTER || '').trim();

  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(publicSupabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(publicSupabaseAnonKey),
      'import.meta.env.VITE_GOOGLE_MAPS_API_KEY': JSON.stringify(publicGoogleMapsKey),
      'import.meta.env.VITE_ADSENSE_PUBLISHER_ID': JSON.stringify(
        hasValidAdSenseId ? publicAdSensePublisherId : ''
      ),
      'import.meta.env.VITE_ADSENSE_SLOT_HOME': JSON.stringify(adSenseSlotHome),
      'import.meta.env.VITE_ADSENSE_SLOT_SEARCH': JSON.stringify(adSenseSlotSearch),
      'import.meta.env.VITE_ADSENSE_SLOT_INFO': JSON.stringify(adSenseSlotInfo),
      'import.meta.env.VITE_ADSENSE_SLOT_FOOTER': JSON.stringify(adSenseSlotFooter),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Inject official Google AdSense verification meta + async script into HTML <head>
      // only when a valid Publisher ID is configured and not already hardcoded in index.html.
      {
        name: 'inject-google-adsense-head',
        transformIndexHtml(html) {
          if (!hasValidAdSenseId) return html;
          const uncommentedHtml = html.replace(/<!--[\s\S]*?-->/g, '');
          const tags: string[] = [];
          const hasMeta = /<meta\s+[^>]*name=["']google-adsense-account["']/i.test(uncommentedHtml);
          const hasScript =
            /<script\s+[^>]*src=["']https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/i.test(
              uncommentedHtml
            );
          if (!hasMeta) {
            tags.push(
              `    <meta name="google-adsense-account" content="${publicAdSensePublisherId}" />`
            );
          }
          if (!hasScript) {
            tags.push(
              `    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${publicAdSensePublisherId}" crossorigin="anonymous"></script>`
            );
          }
          if (tags.length === 0) return html;
          return html.replace('</head>', `${tags.join('\n')}\n  </head>`);
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
