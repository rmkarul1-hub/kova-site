import { readFile, writeFile, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as bekle } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import sanatcilar from './konser-sanatcilari.json' with { type: 'json' }

// ı/i farkı yok sayılır: katalogda "EDIS" yazıyor.
const kucuk = s => s.trim().toLocaleLowerCase('tr').replaceAll('ı', 'i')
const oncelikli = new Set(sanatcilar.map(kucuk))
const sehirler = ['İzmir', 'Ankara', 'İstanbul']
const enCok = 3
const aylar = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const sayfa = 100

// Türkiye saatiyle bugün ve yarın.
export function gunler(simdi) {
  const bugun = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(simdi)
  return [bugun, new Date(Date.parse(bugun) + 86400000).toISOString().slice(0, 10)]
}

async function oku(url, key, body) {
  for (let i = 0; ; i++) {
    try {
      const cevap = await fetch(url, {
        headers: { apikey: key, 'Content-Type': 'application/json' },
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      })
      if (!cevap.ok) throw new Error('HTTP ' + cevap.status + ' ' + await cevap.text())
      const veri = await cevap.json()
      if (!Array.isArray(veri)) throw new Error('Konser dizisi bekleniyordu.')
      return veri
    } catch (hata) {
      if (i === 2) throw hata
      await bekle(250 * 2 ** i)
    }
  }
}

function metin(s) {
  if (typeof s !== 'string' || !s.trim()) throw new Error('Eksik veya bozuk konser alanı.')
  return s.trim()
}

function konser(r, alt) {
  const iso = metin(r.date)
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || new Date(iso).toISOString().slice(0, 10) !== iso)
    throw new Error('Bozuk konser tarihi.')
  if (metin(r.date_precision) !== 'day' || iso < alt) return
  const sanatci = metin(r.artist_name?.trim() || r.event_name)
  const sehir = metin(r.venue_city)
  let mekan = metin(r.venue_name)
  if (mekan.toLocaleLowerCase('tr').endsWith(' ' + sehir.toLocaleLowerCase('tr')))
    mekan = mekan.slice(0, -sehir.length).trim()
  const [yil, ay, gun] = iso.split('-')
  return { iso, tarih: `${gun}.${ay}.${yil}`, tarih_uzun: `${+gun} ${aylar[ay - 1]} ${yil}`, sanatci, mekan, sehir }
}

// O günün konserleri (öncelikli sanatçılar önce, en çok üç); o gün yoksa sıradaki tek konser.
export function gorunen(konserler, gun) {
  const gelecek = konserler.filter(k => k.iso >= gun)
  if (!gelecek.length) return []
  const ilk = gelecek.reduce((a, k) => k.iso < a ? k.iso : a, gelecek[0].iso)
  const adlar = new Set()
  const tekil = gelecek.filter(k => k.iso === ilk && !adlar.has(kucuk(k.sanatci)) && adlar.add(kucuk(k.sanatci)))
  const sirali = [true, false].flatMap(s => tekil.filter(k => oncelikli.has(kucuk(k.sanatci)) === s))
  return sirali.slice(0, ilk === gun ? enCok : 1)
}

async function listele(base, key, [bugun, yarin]) {
  const liste = []
  for (const sehir of sehirler) {
    // Uygulamadaki sıra: tarih, saat, kimlik.
    const satirlar = await oku(new URL('rpc/upcoming_concerts_ranked', base), key,
      { p_country: 'TR', p_city: sehir, p_limit: sayfa, p_offset: 0 })
    const konserler = []
    let bozuk = 0
    for (const r of satirlar) {
      try {
        const k = konser(r, bugun)
        if (k) konserler.push(k)
      } catch {
        bozuk++
      }
    }
    if (bozuk) {
      console.warn(`${bozuk} bozuk konser satırı atlandı.`)
      if (bozuk === satirlar.length) throw new Error('Yanıttaki tüm konser satırları bozuk.')
    }
    // Yarınkiler gizli yazılır: gece yarısı ile sabahki yenileme arasında sayfa onları açar.
    const simdi = gorunen(konserler, bugun)
    const sonra = gorunen(konserler, yarin).filter(k => !simdi.includes(k))
    liste.push(...simdi.map(k => ({ ...k, gizli: '' })), ...sonra.map(k => ({ ...k, gizli: ' hidden' })))
  }
  if (!liste.length) throw new Error('Uygun konser bulunamadı.')
  return liste
}

const kacis = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export async function sayfayiOku(kok) {
  const dosya = resolve(kok, 'cikti/index.html')
  const html = await readFile(dosya, 'utf8')
  const kalip = (await readFile(resolve(kok, 'konser-satiri.html'), 'utf8')).trim()
  const bas = '<!-- konserler:bas -->', son = '<!-- konserler:son -->'
  const i = html.indexOf(bas) + bas.length, j = html.indexOf(son)
  if (html.split(bas).length !== 2 || html.split(son).length !== 2 || j < i ||
      (!kalip.includes('{{tarih}}') && !kalip.includes('{{tarih_uzun}}')) ||
      !['iso','sanatci','mekan','sehir','gizli'].every(ad => kalip.includes('{{' + ad + '}}')))
    throw new Error('Konser işaretleri veya kalıbı bozuk.')
  return { dosya, html, kalip, i, j }
}

export async function guncelle(kok, deneme, simdi = new Date()) {
  for (const ad of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'])
    if (!process.env[ad]?.trim()) throw new Error(ad)
  const { dosya, html, kalip, i, j } = await sayfayiOku(kok)
  const base = new URL('/rest/v1/', process.env.SUPABASE_URL)
  const liste = await listele(base, process.env.SUPABASE_PUBLISHABLE_KEY, gunler(simdi))
  const nl = html.includes('\r\n') ? '\r\n' : '\n'
  const satirlar = liste.map(k => kalip.replace(/\{\{(iso|tarih|tarih_uzun|sanatci|mekan|sehir|gizli)\}\}/g,
    (_, ad) => k[ad].replace(/[&<>"']/g, c => kacis[c]))).join(nl)
  if (deneme) return console.log(satirlar)
  const sonuc = html.slice(0, i) + nl + satirlar + nl + html.slice(j)
  if (sonuc === html) return
  const gecici = dosya + '.' + randomUUID()
  try {
    await writeFile(gecici, sonuc, { flag: 'wx' })
    await rename(gecici, dosya)
  } finally {
    await rm(gecici, { force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { dizin: { type: 'string' }, deneme: { type: 'boolean' } } })
    await guncelle(values.dizin ?? fileURLToPath(new URL('../', import.meta.url)), values.deneme)
  } catch (hata) {
    const key = process.env.SUPABASE_PUBLISHABLE_KEY
    console.error(key ? hata.message.replaceAll(key, '[gizli]') : hata.message)
    process.exitCode = 1
  }
}
