// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { workflow } from "workflow/vite";
import type { ConfigEnv } from "vite";

const lovableConfig = defineConfig({
  // Durable workers use the Node runtime. Vercel builds retain their native
  // queue handlers; local builds expose a portable Node preview.
  nitro: {
    preset:
      process.env["VERCEL"] === "1" || process.env["VYRON_BUILD_TARGET"] === "vercel"
        ? "vercel"
        : "node-server",
  },
  vite: {
    ssr: { external: ["pdfjs-dist"] },
    optimizeDeps: {
      // Prebundle shared dialog dependencies together with React. Reject stale
      // requests so an open preview reloads instead of mixing React instances.
      include: [
        "@radix-ui/react-dialog",
        "@radix-ui/react-alert-dialog",
        "@radix-ui/react-slot",
        "@radix-ui/react-popover",
        "@radix-ui/react-switch",
        "date-fns",
        "date-fns/locale",
        "react-day-picker",
      ],
      ignoreOutdatedRequests: false,
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});

export default async (env: ConfigEnv) => {
  const config = await lovableConfig(env);
  // Lovable installs Nitro only for builds. Workflow also needs its HTTP
  // handlers during development; add that missing instance only in serve mode.
  const developmentServer = env.command === "serve" ? [(await import("nitro/vite")).nitro()] : [];
  // The wrapper appends user plugins. Prepend the Workflow transform to the
  // resolved config so it runs before the existing TanStack/React/Nitro plugins.
  return { ...config, plugins: [workflow(), ...developmentServer, ...(config.plugins ?? [])] };
};
