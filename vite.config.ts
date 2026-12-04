import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { cpSync, existsSync } from "node:fs";

// Excalidraw loads its canvas fonts from <base>/fonts/… — copy them into public/
function copyExcalidrawFonts() {
  return {
    name: "copy-excalidraw-fonts",
    buildStart() {
      const src = "node_modules/@excalidraw/excalidraw/dist/prod/fonts";
      if (!existsSync("public/fonts/Excalifont")) cpSync(src, "public/fonts", { recursive: true });
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the app from /<repo>/ — the workflow passes it as BASE
  base: process.env.BASE ?? "/",
  define: {
    "process.env.IS_PREACT": JSON.stringify("false"),
  },
  plugins: [
    copyExcalidrawFonts(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/*.png", "icons/*.svg", "favicon.ico"],
      workbox: {
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        // the big CJK font set is cached on first use instead of up-front
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
        globIgnores: ["fonts/Xiaolai/**"],
        navigateFallback: "index.html",
        // the download page is its own page, not part of the app
        navigateFallbackDenylist: [/\/download\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes("/fonts/"),
            handler: "CacheFirst",
            options: { cacheName: "excalidraw-fonts", expiration: { maxEntries: 400 } },
          },
        ],
      },
      manifest: {
        id: "excalidraw-sync",
        name: "كراساتي — Excalidraw Sync",
        short_name: "كراساتي",
        description: "كراسات Excalidraw متزامنة على كل أجهزتك عبر Google Drive",
        lang: "ar",
        dir: "rtl",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        orientation: "any",
        start_url: ".",
        scope: ".",
        theme_color: "#1f3a75",
        background_color: "#eef1f4",
        categories: ["productivity", "graphics"],
        icons: [
          // Windows and Android pick the nearest size; without the small ones
          // the taskbar gets a downscaled 192px cover and it smudges.
          { src: "icons/icon-16.png", sizes: "16x16", type: "image/png" },
          { src: "icons/icon-32.png", sizes: "32x32", type: "image/png" },
          { src: "icons/icon-48.png", sizes: "48x48", type: "image/png" },
          { src: "icons/icon-64.png", sizes: "64x64", type: "image/png" },
          { src: "icons/icon-96.png", sizes: "96x96", type: "image/png" },
          { src: "icons/icon-128.png", sizes: "128x128", type: "image/png" },
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        // Windows / ChromeOS: double-click a .excalidraw file to open it here
        file_handlers: [
          {
            action: ".",
            accept: {
              "application/vnd.excalidraw+json": [".excalidraw"],
            },
          },
        ],
        launch_handler: { client_mode: "focus-existing" },
        shortcuts: [{ name: "كراسة جديدة", url: "./#/new" }],
      } as never,
    }),
  ],
  build: {
    chunkSizeWarningLimit: 4000,
  },
  test: {
    environment: "node",
  },
} as never);
