import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commonsDirectUrl, commonsSrcSet } from '../src/services/wikimedia.ts'

test('direct URLs use only standard Wikimedia widths and never upscale', () => {
  assert.match(commonsDirectUrl('Tour Eiffel Wikimedia Commons.jpg', 1000, 2900), /\/thumb\/a\/a8\/Tour_Eiffel_Wikimedia_Commons\.jpg\/1280px-/)
  assert.equal(commonsDirectUrl('Small.jpg', 960, 640), 'https://upload.wikimedia.org/wikipedia/commons/7/71/Small.jpg')
})

test('srcset lists standard sizes below the original, then the original', () => {
  const s = commonsSrcSet('Tour Eiffel Wikimedia Commons.jpg', 2900)
  assert.deepEqual(s.map((x) => x.width), [330, 500, 960, 1280, 1920, 2900])
  assert.match(s.at(-1)!.url, /commons\/a\/a8\/Tour_Eiffel_Wikimedia_Commons\.jpg$/)
  assert.deepEqual(commonsSrcSet('Huge.jpg', 12000).map((x) => x.width), [330, 500, 960, 1280, 1920, 3840])
})
