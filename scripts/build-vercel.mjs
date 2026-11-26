import { spawn } from "node:child_process";
const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "build"], {
  stdio: "inherit",
  windowsHide: true,
  env: { ...process.env, VYRON_BUILD_TARGET: "vercel" },
});
child.on("error", () => {
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
