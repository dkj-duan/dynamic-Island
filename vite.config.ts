import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-core",
              test: /[/\\]node_modules[/\\](?:react|react-dom|scheduler)[/\\]/,
              priority: 2,
            },
            {
              name: "vendor-antd-core",
              test: /[/\\]node_modules[/\\](?:@rc-component|@ant-design)[/\\]/,
              priority: 1,
            },
            {
              name: "vendor-antd",
              test: /[/\\]node_modules[/\\]antd[/\\]/,
            },
          ],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    // Bind IPv4 explicitly: resolving `localhost` can yield ::1 only, which
    // Windows WebView2 does not reach, leaving the window blank.
    host: host || "127.0.0.1",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
