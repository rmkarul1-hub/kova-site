import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { readFile, writeFile, mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunler, gorunen } from './konser-guncelle.mjs'
import adlar from './konser-sanatcilari.json' with { type: 'json' }

const kok = fileURLToPath(new URL('../', import.meta.url))
const html = '<main><!-- konserler:bas -->Eski liste<!-- konserler:son --></main>'
const kalip = '<p{{gizli}} data-gun="{{iso}}">{{tarih}} | {{sanatci}} | {{mekan}} · {{sehir}}</p>'
const [bugun, yarin] = gunler(new Date())
const ileri = n => new Date(Date.parse(bugun) + n * 86400000).toISOString().slice(0, 10)
let no = 0
const satir = (sehir, date, artist_name, ek = {}) => ({
  id: 'k' + ++no, date, date_precision: 'day', event_name: null, artist_name,
  venue_name: 'Salon ' + sehir, venue_city: sehir, ...ek })

async function ortam(t, veri, satirKalibi = kalip) {
  const dizin = await mkdtemp(resolve(kok, 'araclar/deneme-'))
  t.after(() => rm(dizin, { recursive: true, force: true }))
  await mkdir(resolve(dizin, 'cikti'))
  const yol = resolve(dizin, 'cikti/index.html')
  await writeFile(yol, html)
  await writeFile(resolve(dizin, 'konser-satiri.html'), satirKalibi)
  const istekler = []
  const sunucu = createServer(async (req, res) => {
    let body = ''
    for await (const parca of req) body += parca
    body = JSON.parse(body)
    istekler.push({ url: new URL(req.url, 'http://localhost'), body })
    if (typeof veri === 'function') return veri(res, body)
    res.end(JSON.stringify(Array.isArray(veri) ? veri.filter(k => !k || !k.venue_city || k.venue_city === body.p_city) : veri))
  })
  sunucu.listen(0, '127.0.0.1')
  await once(sunucu, 'listening')
  t.after(() => sunucu.close())
  const env = { ...process.env, SUPABASE_URL: 'http://127.0.0.1:' + sunucu.address().port,
    SUPABASE_PUBLISHABLE_KEY: 'sahte-anahtar' }
  const calistir = (...args) => promisify(execFile)(process.execPath,
    [resolve(kok, 'araclar/konser-guncelle.mjs'), '--dizin', dizin, ...args], { env })
  return { calistir, istekler, oku: () => readFile(yol, 'utf8'), zaman: async () => (await stat(yol)).mtimeMs }
}
const cozum = s => [...s.matchAll(/<p( hidden)? data-gun="([^"]+)">[^|]+\| ([^|]+) \| .*? · ([^<]+)</g)]
  .map(m => [m[4], m[3], m[2], m[1] ? 'gizli' : 'acik'].join(' '))

test('bugün ve yarın Türkiye gününe göre bulunur', () => {
  assert.deepEqual(gunler(new Date('2026-12-30T20:59:59Z')), ['2026-12-30', '2026-12-31'])
  assert.deepEqual(gunler(new Date('2026-12-30T21:00:00Z')), ['2026-12-31', '2027-01-01'])
})

test('üç şehir sorulur, sıra İzmir, Ankara, İstanbul', async t => {
  const o = await ortam(t, [satir('İstanbul', bugun, 'A'), satir('Ankara', bugun, 'B'), satir('İzmir', bugun, 'C')])
  const { stdout } = await o.calistir('--deneme')
  assert.equal(await o.oku(), html)
  assert.deepEqual(cozum(stdout), [`İzmir C ${bugun} acik`, `Ankara B ${bugun} acik`, `İstanbul A ${bugun} acik`])
  assert.deepEqual(o.istekler.map(i => i.body), ['İzmir', 'Ankara', 'İstanbul'].map(p_city =>
    ({ p_country: 'TR', p_city, p_limit: 100, p_offset: 0 })))
  assert.ok(o.istekler.every(i => i.url.pathname === '/rest/v1/rpc/upcoming_concerts_ranked'))
})

test('şehir başına en çok üç konser, öncelikli sanatçılar önce', async t => {
  const o = await ortam(t, [satir('İstanbul', bugun, 'A'), satir('İstanbul', bugun, 'B'), satir('İstanbul', bugun, 'C'),
    satir('İstanbul', bugun, 'D'), satir('İstanbul', bugun, adlar[0].toLocaleUpperCase('tr'))])
  const { stdout } = await o.calistir('--deneme')
  assert.deepEqual(cozum(stdout), [adlar[0].toLocaleUpperCase('tr'), 'A', 'B'].map(a => `İstanbul ${a} ${bugun} acik`))
})

test('sitede adı geçmeyen öncelikli sanatçılar da öne alınır', () => {
  for (const ad of ['Kenan Doğulu', 'Yalın', 'Hayko Cepkin', 'Adamlar', 'Duman', 'Edis', 'EDIS', 'YALIN']) {
    const liste = ['A', 'B', 'C', ad].map(sanatci => ({ sanatci, iso: bugun }))
    assert.deepEqual(gorunen(liste, bugun).map(k => k.sanatci), [ad, 'A', 'B'])
  }
})

test('o gün konser yoksa o şehrin sıradaki tek konseri', async t => {
  const o = await ortam(t, [satir('İzmir', ileri(5), 'A'), satir('İzmir', ileri(5), adlar[1]), satir('İzmir', ileri(9), 'B')])
  const { stdout } = await o.calistir('--deneme')
  assert.deepEqual(cozum(stdout), [`İzmir ${adlar[1]} ${ileri(5)} acik`])
})

test('yarının konserleri gizli yazılır', async t => {
  const o = await ortam(t, [satir('Ankara', bugun, 'A'), satir('Ankara', yarin, 'B'), satir('Ankara', yarin, 'C'), satir('Ankara', ileri(3), 'D')])
  const { stdout } = await o.calistir('--deneme')
  assert.deepEqual(cozum(stdout), [`Ankara A ${bugun} acik`, `Ankara B ${yarin} gizli`, `Ankara C ${yarin} gizli`])
})

test('yarın boşsa ertesi konser gizli yazılır', async t => {
  const o = await ortam(t, [satir('Ankara', bugun, 'A'), satir('Ankara', ileri(4), 'D')])
  const { stdout } = await o.calistir('--deneme')
  assert.deepEqual(cozum(stdout), [`Ankara A ${bugun} acik`, `Ankara D ${ileri(4)} gizli`])
})

test('aynı sanatçı aynı gün bir kez görünür', () => {
  const k = (sanatci, iso) => ({ sanatci, iso })
  assert.deepEqual(gorunen([k('A', bugun), k('a', bugun), k('B', bugun)], bugun).map(x => x.sanatci), ['A', 'B'])
  assert.deepEqual(gorunen([], bugun), [])
})

test('yazılan dosya aynıysa dokunulmaz, mekân adındaki şehir atılır', async t => {
  const o = await ortam(t, [satir('İzmir', bugun, 'A')])
  await o.calistir()
  assert.match(await o.oku(), /\| Salon · İzmir/)
  const zaman = await o.zaman()
  await o.calistir()
  assert.equal(await o.zaman(), zaman)
})

test('kısa ve uzun tarih birlikte yazılır, uzun tarihte gün sıfırla başlamaz', async t => {
  const o = await ortam(t, [satir('İzmir', '2099-02-05', 'A')], '{{tarih}} {{tarih_uzun}} {{iso}} {{sanatci}} {{mekan}} {{sehir}}{{gizli}}')
  const { stdout } = await o.calistir('--deneme')
  assert.match(stdout, /^05\.02\.2099 5 Şubat 2099 /)
})

test('tarih ya da gizli yer tutucusu yoksa kalıp reddedilir', async t => {
  for (const bozuk of ['{{iso}} {{sanatci}} {{mekan}} {{sehir}}{{gizli}}', '{{tarih}} {{iso}} {{sanatci}} {{mekan}} {{sehir}}']) {
    const o = await ortam(t, [satir('İzmir', bugun, 'A')], bozuk)
    await assert.rejects(o.calistir('--deneme'), /Konser işaretleri veya kalıbı bozuk/)
    assert.equal(o.istekler.length, 0)
  }
})

test('bozuk satırların yalnız sayısı bildirilir, sağlam konserler yazılır', async t => {
  const o = await ortam(t, [satir('İzmir', bugun, 'A'), satir('İzmir', '2099-02-30', 'B'), satir('İzmir', bugun, 'C', { venue_name: 42 }),
    satir('İzmir', bugun, 'Ay', { date_precision: 'month' })])
  const { stderr } = await o.calistir()
  assert.equal(stderr.trim(), '2 bozuk konser satırı atlandı.')
  assert.match(await o.oku(), /\| A \|/)
  assert.doesNotMatch(await o.oku(), /\| (B|C|Ay) \||Eski liste/)
})

test('etkinlik adı kullanılır ve HTML kaçışı yapılır', async t => {
  const o = await ortam(t, [satir('İzmir', bugun, null, { event_name: '<script>&"\'$&', venue_name: 'X <Y>' })])
  const { stdout } = await o.calistir('--deneme')
  assert.ok(stdout.includes('&lt;script&gt;&amp;&quot;&#39;$&amp; | X &lt;Y&gt; · İzmir'))
})

test('bir şehir hata verirse kısmi liste yazılmaz', async t => {
  const o = await ortam(t, (res, body) => {
    if (body.p_city === 'İstanbul') { res.statusCode = 500; return res.end('hata') }
    res.end(JSON.stringify([satir(body.p_city, bugun, 'A')]))
  })
  await assert.rejects(o.calistir())
  assert.equal(await o.oku(), html)
})

for (const [ad, veri] of Object.entries({
  boş: [], diziDegil: {}, bozuk: [null, satir('İzmir', '2099-02-30', 'A')],
  json: res => res.end('{'),
  izin: res => { res.statusCode = 403; res.end('column denied sahte-anahtar') }
})) test(ad + ' yanıtta dosya korunur', async t => {
  const o = await ortam(t, veri)
  const zaman = await o.zaman()
  await assert.rejects(o.calistir(), hata => {
    assert.doesNotMatch(hata.stderr, /sahte-anahtar/)
    if (ad === 'izin') assert.match(hata.stderr, /column denied/)
    return hata.code === 1
  })
  if (['izin','json'].includes(ad)) assert.equal(o.istekler.length, 3)
  assert.equal(await o.oku(), html)
  assert.equal(await o.zaman(), zaman)
})
