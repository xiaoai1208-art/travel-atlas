import type { ImageCredit } from '../components/ui/CommonsImage'

/**
 * Decorative photos used by the site design (not destination data).
 * Each one is hot-linked from Wikimedia Commons and credited as its licence requires.
 */
export const heroImage: { url: string; credit: ImageCredit } = {
  url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/00/Wildflower_Meadow_(6997737191).jpg/1920px-Wildflower_Meadow_(6997737191).jpg',
  credit: {
    title: 'Wildflower Meadow — Mount Rainier National Park',
    author: 'Mount Rainier National Park (NPS)',
    licence: 'Public domain',
    licenceUrl: null,
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Wildflower_Meadow_(6997737191).jpg',
  },
}
