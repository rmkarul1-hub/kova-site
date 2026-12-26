import { readFile, writeFile, rename, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { setTimeout as bekle } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import sanatcilar from './konser-sanatcilari.json' with { type: 'json' }

const ids = new Set(sanatcilar.map(s => s.id))
const aylar = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const sayfa = 100
const secim = 'id,date,date_precision,artists!concerts_primary_artist_id_fkey(id,name),venues!concerts_venue_id_fkey(name,city,timezone)'

export function ilkGun(simdi) {
  const gun = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(simdi)
  return new Date(Date.parse(gun) + 3 * 86400000).toISOString().slice(0, 10)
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

function konser(r, rpc, alt) {
  const iso = metin(r.date)
  if (!/^\d{4}-\d\d-\d\d$/.test(iso) || new Date(iso).toISOString().slice(0, 10) !== iso)
    throw new Error('Bozuk konser tarihi.')
  if (metin(r.date_precision) !== 'day' || iso < alt) return
  const id = Number.isSafeInteger(r.id) ? String(r.id) : metin(r.id)
  const grup = rpc ? null : metin(r.artists?.id)
  if (!rpc && !ids.has(grup)) return
  const sanatci = metin(rpc ? (r.artist_name?.trim() || r.event_name) : r.artists.name)
  const sehir = metin(rpc ? r.venue_city : r.venues?.city)
  let mekan = metin(rpc ? r.venue_name : r.venues?.name)
  if (mekan.toLocaleLowerCase('tr').endsWith(' ' + sehir.toLocaleLowerCase('tr')))
    mekan = mekan.slice(0, -sehir.length).trim()
  const [yil, ay, gun] = iso.split('-')
  const tarih = `${gun}.${ay}.${yil}`
  const tarih_uzun = `${Number(gun)} ${aylar[Number(ay) - 1]} ${yil}`
  return { id, grup, iso, tarih, tarih_uzun, sanatci, mekan, sehir }
}

const sirala = (a, b) => a.iso.localeCompare(b.iso) || a.id.localeCompare(b.id)

async function listele(base, key, alt) {
  const gorulen = new Set()
  const secilen = []
  for (const rpc of [false, true]) {
    const adaylar = []
    const gruplar = new Set()
    const sayfaBaslari = new Set()
    for (let offset = 0; ; offset += sayfa) {
      const url = new URL(rpc ? 'rpc/upcoming_concerts_ranked' : 'concerts', base)
      if (!rpc) url.search = new URLSearchParams({
        select: secim, date_precision: 'eq.day', date: 'gte.' + alt,
        order: 'date.asc,id.asc', limit: sayfa, offset
      })
      const satirlar = await oku(url, key, rpc ? {
        p_country: 'TR', p_city: null, p_limit: sayfa, p_offset: offset
      } : undefined)
      let bozuk = 0
      for (const r of satirlar) {
        let k
        try {
          k = konser(r, rpc, alt)
        } catch {
          bozuk++
          continue
        }
        if (!k || gorulen.has(k.id)) continue
        gorulen.add(k.id)
        adaylar.push(k)
        gruplar.add(k.grup)
      }
      if (bozuk) {
        console.warn(`${bozuk} bozuk konser satırı atlandı.`)
        if (bozuk === satirlar.length) throw new Error('Yanıttaki tüm konser satırları bozuk.')
      }
      if (satirlar.length < sayfa || (rpc ? adaylar.length + secilen.length >= 3 : gruplar.size >= 3)) break
      const bas = satirlar.find(r => Number.isSafeInteger(r?.id) || typeof r?.id === 'string')?.id
      if (sayfaBaslari.has(bas)) throw new Error('Sayfalama ilerlemiyor.')
      sayfaBaslari.add(bas)
    }
    adaylar.sort(sirala)
    if (rpc) secilen.push(...adaylar.slice(0, 3 - secilen.length))
    else {
      const sayilar = new Map()
      const ikinci = []
      for (const k of adaylar) {
        const n = sayilar.get(k.grup) ?? 0
        if (!n) secilen.push(k)
        if (n === 1) ikinci.push(k)
        sayilar.set(k.grup, n + 1)
        if (secilen.length === 3) break
      }
      secilen.push(...ikinci.slice(0, 3 - secilen.length))
    }
    if (secilen.length === 3) break
  }
  if (!secilen.length) throw new Error('Uygun konser bulunamadı.')
  return secilen.sort(sirala)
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
      !['iso','sanatci','mekan','sehir'].every(ad => kalip.includes('{{' + ad + '}}')))
    throw new Error('Konser işaretleri veya kalıbı bozuk.')
  return { dosya, html, kalip, i, j }
}

export async function guncelle(kok, deneme, simdi = new Date()) {
  for (const ad of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY'])
    if (!process.env[ad]?.trim()) throw new Error(ad)
  const { dosya, html, kalip, i, j } = await sayfayiOku(kok)
  const base = new URL('/rest/v1/', process.env.SUPABASE_URL)
  const liste = await listele(base, process.env.SUPABASE_PUBLISHABLE_KEY, ilkGun(simdi))
  const nl = html.includes('\r\n') ? '\r\n' : '\n'
  const satirlar = liste.map(k => kalip.replace(/\{\{(iso|tarih|tarih_uzun|sanatci|mekan|sehir)\}\}/g,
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
