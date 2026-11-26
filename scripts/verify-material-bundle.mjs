import { readdir, realpath } from "node:fs/promises";
import { resolve, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { pdfFixture } from "../src/test/fixtures/ai-support.ts";

const server = await realpath(resolve(process.argv[2] ?? ".output/server"));
const moduleName = (await readdir(resolve(server, "_ssr"))).find(
  (name) => name.startsWith("materials.server-") && name.endsWith(".mjs"),
);
if (!moduleName) throw Error("No built material module.");
const requireFromBuild = createRequire(pathToFileURL(resolve(server, "_ssr", moduleName)));
const pdfPath = await realpath(requireFromBuild.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
const offset = relative(server, pdfPath);
if (offset.startsWith(".." + sep) || offset === ".." || resolve(server, offset) !== pdfPath)
  throw Error("PDF.js was not packaged inside the standalone server.");
const { getDocument } = await import(pathToFileURL(pdfPath).href);
const task = getDocument({
  data: pdfFixture(["Deployed source page one", "Deployed source page two"]),
  verbosity: 0,
});
try {
  const doc = await task.promise,
    page = await doc.getPage(2),
    content = await page.getTextContent();
  if (
    doc.numPages !== 2 ||
    !content.items.some((item) => "str" in item && item.str === "Deployed source page two")
  )
    throw Error("Built PDF runtime could not extract source text.");
  console.log(
    JSON.stringify({
      standalonePdfPackage: true,
      workerLoaded: true,
      pages: doc.numPages,
      secondPageTextVerified: true,
    }),
  );
} finally {
  await task.destroy();
}
