import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Date de build affichée dans l'en-tête : permet de vérifier quelle version est en ligne.
  define: { __BUILD_DATE__: JSON.stringify(new Date().toISOString()) },
  base: '/cuisineMaker/',
  build: {
    outDir: 'docs',
  },
})
