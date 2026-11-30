import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, 'src');
const resolveFromTiptapCore = createRequire(
    createRequire(import.meta.url).resolve('@tiptap/core'),
);
const tiptapPmModel = resolveFromTiptapCore
    .resolve('@tiptap/pm/model')
    .replace(/\.cjs$/, '.js');
const tiptapPmState = resolveFromTiptapCore
    .resolve('@tiptap/pm/state')
    .replace(/\.cjs$/, '.js');

export default defineConfig({
    plugins: [react(), tailwindcss()],
    clearScreen: false,
    resolve: {
        alias: {
            '@tiptap/pm/model': tiptapPmModel,
            '@tiptap/pm/state': tiptapPmState,
            '@': src,
        },
        dedupe: ['react', 'react-dom'],
    },
    server: {
        port: 1420,
        strictPort: true,
        watch: { ignored: ['**/src-tauri/**'] },
    },
    build: {
        target: 'safari15',
        outDir: 'dist',
        emptyOutDir: true,
        rollupOptions: {
            output: {
                // * Only libraries the first screen already loads are grouped (cacheable, parallel); monaco and xterm stay out so their lazy loading is untouched.
                manualChunks(id) {
                    if (!id.includes('node_modules')) {
                        return undefined;
                    }

                    if (id.includes('node_modules/@radix-ui')) {
                        return 'vendor-radix';
                    }

                    return undefined;
                },
            },
        },
    },
});
