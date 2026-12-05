/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    // --localstorage-file no está permitido en NODE_OPTIONS en Node 20/24 (CI).
    // El flag viaja a los procesos worker de vitest mediante execArgv (vitest 4
    // lo pasa al proceso node de cada worker). --maxWorkers=1 en test:run evita
    // carreras sobre el único fichero SQLite compartido (.localstorage-test).
    pool: 'forks',
    execArgv: ['--localstorage-file', './.localstorage-test'],
  },
})
