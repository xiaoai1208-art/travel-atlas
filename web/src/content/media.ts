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

/** One landscape of the home page's cover slideshow: the photo, what and where it is, and its credit. */
export type HeroSlide = {
  /** Commons thumbnail path (".../thumb/x/xy/Name.jpg") — sizes are added as "/<width>px-Name.jpg". */
  path: string
  file: string
  label: { zh: string; en: string }
  /** Where the eye should stay when the photo is cropped (CSS object-position). */
  focus?: string
  credit: ImageCredit
}

const BY_SA_4 = { licence: 'CC BY-SA 4.0', licenceUrl: 'https://creativecommons.org/licenses/by-sa/4.0' }
const CC0 = { licence: 'CC0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' }

/**
 * Cover photos: Featured pictures on Wikimedia Commons (free licences; author and licence from each
 * file's page, checked 2026-12-22), hot-linked from Commons' media servers and credited on screen.
 */
export const heroSlides: HeroSlide[] = [
  {
    path: '2/22',
    file: 'Diamonds_Thudufushi_Beach_and_Water_Villas,_May_2017_-09.jpg',
    label: { zh: '大海 · 马尔代夫图杜富希岛', en: 'Ocean · Thudufushi, Maldives' },
    credit: { title: 'Diamonds Thudufushi Beach and Water Villas, May 2017', author: 'Martin Falbisoner', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Diamonds_Thudufushi_Beach_and_Water_Villas,_May_2017_-09.jpg' },
  },
  {
    path: 'e/e7',
    file: 'Айсберг_в_районе_ЗФИ.jpg',
    label: { zh: '冰海 · 北冰洋法兰士约瑟夫地群岛', en: 'Sea ice · Franz Josef Land, Arctic Ocean' },
    credit: { title: 'Айсберг в районе ЗФИ (iceberg near Franz Josef Land)', author: 'Николай Гернет', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:%D0%90%D0%B9%D1%81%D0%B1%D0%B5%D1%80%D0%B3_%D0%B2_%D1%80%D0%B0%D0%B9%D0%BE%D0%BD%D0%B5_%D0%97%D0%A4%D0%98.jpg' },
  },
  {
    path: '2/21',
    file: 'Matterhorn_sunset_2016_(Unsplash).jpg',
    label: { zh: '高山 · 阿尔卑斯山马特洪峰', en: 'Mountains · The Matterhorn, Alps' },
    focus: '50% 40%',
    credit: { title: 'Matterhorn sunset 2016', author: 'Sam Ferrara', ...CC0, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Matterhorn_sunset_2016_(Unsplash).jpg' },
  },
  {
    path: 'f/f1',
    file: 'Dead_Vlei,_Sossusvlei,_Namibia,_2018-08-06,_DD_086.jpg',
    label: { zh: '沙漠 · 纳米比亚死亡谷', en: 'Desert · Dead Vlei, Namibia' },
    focus: '60% 50%',
    credit: { title: 'Dead Vlei, Sossusvlei, Namibia', author: 'Diego Delso', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Dead_Vlei,_Sossusvlei,_Namibia,_2018-08-06,_DD_086.jpg' },
  },
  {
    path: '8/86',
    file: 'Lofoten,_Norway_(Unsplash).jpg',
    label: { zh: '极光 · 挪威罗弗敦群岛', en: 'Aurora · Lofoten, Norway' },
    credit: { title: 'Lofoten, Norway', author: 'Johannes Groll', ...CC0, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lofoten,_Norway_(Unsplash).jpg' },
  },
  {
    path: '3/31',
    file: 'Houses_of_Reine_by_Gravdalsbukta,_Moskenes,_Nordland,_Norway,_2022_June.jpg',
    label: { zh: '峡湾渔村 · 挪威雷纳', en: 'Fjord village · Reine, Norway' },
    credit: { title: 'Houses of Reine by Gravdalsbukta, Moskenes, Norway', author: 'Simo Räsänen (Ximonic)', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Houses_of_Reine_by_Gravdalsbukta,_Moskenes,_Nordland,_Norway,_2022_June.jpg' },
  },
  {
    path: '7/7c',
    file: 'Princetown_(AU),_Port_Campbell_National_Park,_Twelve_Apostles_--_2019_--_0930.jpg',
    label: { zh: '海岸 · 澳大利亚十二门徒岩', en: 'Coast · Twelve Apostles, Australia' },
    credit: { title: 'Twelve Apostles, Port Campbell National Park', author: 'Dietmar Rabich', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Princetown_(AU),_Port_Campbell_National_Park,_Twelve_Apostles_--_2019_--_0930.jpg' },
  },
  {
    path: 'd/d0',
    file: 'Wooden_walkway_leading_to_a_hut_with_straw_roof_in_front_of_karst_mountains_with_mist,_at_sunrise,_Vang_Vieng,_Laos.jpg',
    label: { zh: '山间晨雾 · 老挝万荣', en: 'Misty karst · Vang Vieng, Laos' },
    credit: { title: 'Karst mountains with mist at sunrise, Vang Vieng', author: 'Basile Morin', ...BY_SA_4, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Wooden_walkway_leading_to_a_hut_with_straw_roof_in_front_of_karst_mountains_with_mist,_at_sunrise,_Vang_Vieng,_Laos.jpg' },
  },
  {
    path: '0/00',
    file: 'Wildflower_Meadow_(6997737191).jpg',
    label: { zh: '花海 · 美国雷尼尔山国家公园', en: 'Wildflowers · Mount Rainier, USA' },
    credit: heroImage.credit,
  },
]

/** The photo at a width Commons serves as a standard thumbnail size. */
export function slideUrl(s: HeroSlide, width: 960 | 1280 | 1920): string {
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${s.path}/${encodeURIComponent(s.file)}/${width}px-${encodeURIComponent(s.file)}`
}
