import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countries, getCountry } from '../src/data/countries.ts'
import { fileNameFromWikidataUrl, parseWktPoint } from '../src/services/wikimedia.ts'

test('country dataset loads with Chinese names and continents', () => {
  assert.ok(countries.length >= 240, `only ${countries.length} countries`)
  const my = getCountry('my')!
  assert.equal(my.name.zh, '马来西亚')
  assert.equal(my.continent, 'asia')
  assert.deepEqual(my.currencies.map((c) => c.code), ['MYR'])
  assert.equal(getCountry('BR')!.continent, 'south_america')
  assert.equal(getCountry('MX')!.continent, 'north_america')
  assert.equal(getCountry('AQ')!.continent, 'antarctica')
  assert.equal(getCountry('ZZ'), undefined)
  assert.ok(countries.every((c) => c.name.zh && c.latlng.length === 2))
})

/** Characters that only exist in Traditional Chinese — none may appear in country names. */
export const TRADITIONAL = /[馬頓蘭區灣國們韓臺與爾亞來時開門無東車書園廟鐘樓廣場聖殿館約熱內盧維嶼華龍鳳灣會議廳聯羅薩麥島]/

test('country names are Simplified Chinese and Dominica is not the Dominican Republic', () => {
  const bad = countries.filter((c) => TRADITIONAL.test(c.name.zh) || TRADITIONAL.test(c.name.officialZh)).map((c) => `${c.code} ${c.name.zh}`)
  assert.deepEqual(bad, [])
  assert.equal(getCountry('DM')!.name.zh, '多米尼克')
  assert.equal(getCountry('DO')!.name.zh, '多米尼加')
  assert.notEqual(getCountry('MF')!.name.zh, getCountry('SX')!.name.zh)
})

test('wikidata helpers', () => {
  assert.equal(fileNameFromWikidataUrl('http://commons.wikimedia.org/wiki/Special:FilePath/Japanese%20lanterns%20banner.jpg'), 'Japanese lanterns banner.jpg')
  assert.deepEqual(parseWktPoint('Point(139.69 35.68)'), [35.68, 139.69])
  assert.equal(parseWktPoint(undefined), null)
})
