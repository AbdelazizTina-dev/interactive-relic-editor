import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative paths, so the built site works at any address, a subfolder included.
export default defineConfig({
  base: './',
  plugins: [react()],
  assetsInclude: ['**/*.traineddata.gz'],
})
