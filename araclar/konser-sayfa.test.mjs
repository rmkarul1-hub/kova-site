import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sayfayiOku } from './konser-guncelle.mjs'

test('yayın sayfasında konser işaretleri tek ve sıralı, satır kalıbı geçerli', async () => {
  await sayfayiOku(fileURLToPath(new URL('../', import.meta.url)))
})
