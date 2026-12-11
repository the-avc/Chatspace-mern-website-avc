import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/**/*.test.js'],
        hookTimeout: 120000, //first run downloads the mongodb binary
        testTimeout: 20000,
    },
});
