import { defineConfig } from "nitro";

export default defineConfig({
  // PDF.js loads its worker and fonts at runtime relative to the package.
  // Preserve the pinned package as files in the deployable server output.
  traceDeps: ["pdfjs-dist*"],
});
