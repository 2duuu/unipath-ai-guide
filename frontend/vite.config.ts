import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// https://vitejs.dev/config/
// The API runs separately on port 8084 (backend/start_api.sh).
const apiProxy = {
  '/api': {
    target: 'http://localhost:8084',
    changeOrigin: true,
  },
};

export default defineConfig({
  server: {
    host: "::",
    port: 3000,
    hmr: {
      overlay: false,
    },
    proxy: apiProxy,
  },
  // `vite preview` serves the production build; the end-to-end tests use it.
  preview: {
    proxy: apiProxy,
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
