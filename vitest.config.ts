import { defineConfig } from 'vitest/config';

// Birim testleri (npm run test:unit): veritabanı ve tarayıcı gerektirmeyen kod. Uygulamanın vite.config.ts dosyasını
// kullanmaz; uçtan uca testler Playwright ile tests/e2e altındadır.
export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/lib/glc/**/*.test.ts']
	}
});
