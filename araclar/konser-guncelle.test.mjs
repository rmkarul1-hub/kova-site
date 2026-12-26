import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { once } from 'node:events'
import { readFile, writeFile, mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ilkGun } from './konser-guncelle.mjs'
import adlar from './konser-sanatcilari.json' with { type: 'json' }

const kok = fileURLToPath(new URL('../', import.meta.url))
const html = '<main><!-- konserler:bas -->Eski liste<!-- konserler:son --></main>'
const kalip = '<p data-gun="{{iso}}">{{tarih}} | {{sanatci}} | {{mekan}} · {{sehir}}</p>'
const satir = (id, n, gun) => ({
  id, date: '2099-01-' + String(gun).padStart(2, '0'), date_precision: 'day',
  artists: { id: adlar[n].id, name: adlar[n].ad },
  venues: { name: 'Blind İstanbul', city: 'İstanbul', timezone: 'Europe/Istanbul' }
})

async function ortam(t, ana, ek = [], satirKalibi = kalip) {
  const dizin = await mkdtemp(resolve(kok, 'araclar/deneme-'))
  t.after(() => rm(dizin, { recursive: true, force: true }))
  await mkdir(resolve(dizin, 'cikti'))
  const yol = resolve(dizin, 'cikti/index.html')
  await writeFile(yol, html)
  await writeFile(resolve(dizin, 'konser-satiri.html'), satirKalibi)
  const istekler = []
  const sunucu = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    let body = ''
    for await (const parca of req) body += parca
    istekler.push({ url, body: body && JSON.parse(body) })
    const veri = body ? ek : ana
    if (typeof veri === 'function') return veri(res, url)
    res.end(JSON.stringify(veri))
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

test('İstanbul gece yarısı ve üç günlük eşik', () => {
  assert.equal(ilkGun(new Date('2026-12-29T20:59:59Z')), '2027-01-01')
  assert.equal(ilkGun(new Date('2026-12-29T21:00:00Z')), '2027-01-02')
})

test('ayrı sanatçılar, tarih sırası, deneme, farklı dizin ve değişmeyen dosya', async t => {
  const o = await ortam(t, [satir(4,2,6), satir(2,0,3), satir(1,0,2), satir(3,1,4), satir(5,3,7)])
  const { stdout } = await o.calistir('--deneme')
  assert.equal(await o.oku(), html)
  assert.deepEqual(stdout.match(/\d\d\.01\.2099/g), ['02.01.2099','04.01.2099','06.01.2099'])
  assert.match(stdout, /Blind · İstanbul/)
  assert.equal(o.istekler.length, 1)
  const q = o.istekler[0].url.searchParams
  assert.equal(q.get('date_precision'), 'eq.day')
  assert.equal(q.get('order'), 'date.asc,id.asc')
  assert.equal(q.get('select'), 'id,date,date_precision,artists!concerts_primary_artist_id_fkey(id,name),venues!concerts_venue_id_fkey(name,city,timezone)')
  await o.calistir()
  const zaman = await o.zaman()
  assert.ok((await o.oku()).includes(stdout.trim()))
  await o.calistir()
  assert.equal(await o.zaman(), zaman)
})

const alanlar = '{{iso}} {{sanatci}} {{mekan}} {{sehir}}'

test('kısa ve uzun tarih birlikte yazılır, uzun tarihte gün sıfırla başlamaz', async t => {
  const konser = { ...satir(1,0,5), date: '2099-02-05' }
  const o = await ortam(t, [konser], [], '{{tarih}} {{tarih_uzun}} ' + alanlar)
  const { stdout } = await o.calistir('--deneme')
  assert.match(stdout, /^05\.02\.2099 5 Şubat 2099 /)
})

test('tarih için yalnız {{tarih_uzun}} yeterlidir', async t => {
  const o = await ortam(t, [satir(1,0,12)], [], '{{tarih_uzun}} ' + alanlar)
  const { stdout } = await o.calistir('--deneme')
  assert.match(stdout, /^12 Ocak 2099 /)
})

test('iki tarih yer tutucusu da yoksa kalıp reddedilir', async t => {
  const o = await ortam(t, [satir(1,0,5)], [], alanlar)
  await assert.rejects(o.calistir('--deneme'), /Konser işaretleri veya kalıbı bozuk/)
  assert.equal(o.istekler.length, 0)
})

test('bozuk satırların yalnız sayısı bildirilir, sağlam konserler yazılır', async t => {
  const a = satir(1,0,5)
  const o = await ortam(t, [
    { ...a, artists: null }, { ...a, date: '2099-02-30' },
    { ...a, venues: { name: 'gizli içerik', city: 42 } },
    { ...a, artists: { id: 'liste-disi', name: 'Başka' } }, a
  ])
  const { stderr } = await o.calistir()
  assert.equal(stderr.trim(), '3 bozuk konser satırı atlandı.')
  assert.match(await o.oku(), /05\.01\.2099/)
  assert.doesNotMatch(await o.oku(), /Başka|gizli içerik|Eski liste/)
})

test('RPC satırlarının tamamı bozuksa kısmi liste yazılmaz', async t => {
  const o = await ortam(t, [satir(1,0,5)], [null, {}])
  await assert.rejects(o.calistir(), /tüm konser satırları bozuk/)
  assert.equal(await o.oku(), html)
})

test('sonraki sayfadaki farklı sanatçı ikinci konserden önce seçilir', async t => {
  const o = await ortam(t, (res, url) => {
    const offset = Number(url.searchParams.get('offset'))
    res.end(JSON.stringify(offset === 0
      ? [null, ...Array.from({ length: 99 }, (_, i) => satir(i, i % 2, 3))]
      : [satir(101, 2, 9)]))
  })
  const { stdout } = await o.calistir('--deneme')
  assert.equal(o.istekler[1].url.searchParams.get('offset'), '100')
  assert.match(stdout, /09.01.2099/)
})

test('RPC hatasında kısmi liste yazılmaz', async t => {
  const o = await ortam(t, [satir(1,0,3)], { error: 'bozuk' })
  await assert.rejects(o.calistir())
  assert.equal(await o.oku(), html)
})

test('ikinci konser, RPC, mükerrer, etkinlik adı ve HTML kaçışı', async t => {
  const a = satir(1,0,5)
  a.artists.name = '<script>&"\'$&'
  const ek = { id: 3, date: '2099-01-04', date_precision: 'day', event_name: 'A & B',
    artist_name: null, venue_name: 'X <Y>', venue_city: '"Z"' }
  const o = await ortam(t, [a, a, satir(2,0,6)], [{...ek,id:1}, {...ek,id:4,date_precision:'month'}, { ...ek, venue_name: null }, ek])
  const { stdout } = await o.calistir('--deneme')
  assert.deepEqual(o.istekler[1].body, { p_country:'TR', p_city:null, p_limit:100, p_offset:0 })
  assert.equal(o.istekler[1].url.pathname, '/rest/v1/rpc/upcoming_concerts_ranked')
  assert.deepEqual(stdout.match(/\d\d\.01\.2099/g), ['04.01.2099','05.01.2099','06.01.2099'])
  assert.ok(stdout.includes('&lt;script&gt;&amp;&quot;&#39;$&amp;'))
  assert.ok(stdout.includes('A &amp; B | X &lt;Y&gt; · &quot;Z&quot;'))
})

for (const [ad, veri] of Object.entries({
  boş: [], diziDegil: {}, bozuk: [null, {...satir(2,1,4),date:'2099-02-30'}],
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
