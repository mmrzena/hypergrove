import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		globals: true,
		environment: 'node',
		// Terminal detection must not depend on the host session (e.g. running tests inside Herdr).
		env: { HERDR_ENV: '' },
		coverage: {
			provider: 'c8',
			reporter: ['text', 'json', 'html'],
			exclude: [
				'node_modules/',
				'dist/',
				'src/index.ts',
				'src/main.tsx',
				'src/components/**',
				'src/screens/**',
				'src/navigation/**',
				'**/*.d.ts',
				'**/__tests__/**',
				'**/test/**',
			],
		},
		include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
		exclude: ['node_modules', 'dist', '.idea', '.git', '.cache'],
	},
});
