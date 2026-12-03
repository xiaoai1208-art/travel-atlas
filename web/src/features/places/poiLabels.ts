import type { Lang } from '../../i18n/I18nProvider'
import type { Poi } from './types'

const TYPES: Record<string, [string, string]> = {
  'catering.restaurant': ['餐厅', 'Restaurant'],
  'catering.food_court': ['美食广场', 'Food court'],
  'catering.cafe': ['咖啡馆', 'Café'],
  'catering.cafe.coffee_shop': ['咖啡店', 'Coffee shop'],
  'catering.cafe.coffee': ['咖啡店', 'Coffee shop'],
  'catering.cafe.bubble_tea': ['奶茶店', 'Bubble tea'],
  'catering.cafe.dessert': ['甜品店', 'Dessert café'],
  'catering.cafe.tea': ['茶馆', 'Tea house'],
  'catering.cafe.cake': ['蛋糕店', 'Cake shop'],
  'accommodation.hotel': ['酒店', 'Hotel'],
  'accommodation.guest_house': ['民宿 / 旅馆', 'Guest house'],
  'accommodation.hostel': ['青年旅舍', 'Hostel'],
  'accommodation.motel': ['汽车旅馆', 'Motel'],
  'accommodation.apartment': ['公寓', 'Apartment'],
  'accommodation.chalet': ['小木屋', 'Chalet'],
  'tourism.attraction': ['景点', 'Attraction'],
  'tourism.attraction.viewpoint': ['观景点', 'Viewpoint'],
  'tourism.attraction.artwork': ['艺术品', 'Artwork'],
  'tourism.attraction.artwork.mural': ['壁画', 'Mural'],
  'tourism.attraction.fountain': ['喷泉', 'Fountain'],
  'tourism.sights': ['名胜', 'Sight'],
  'tourism.sights.place_of_worship': ['宗教场所', 'Place of worship'],
  'tourism.sights.place_of_worship.temple': ['寺庙', 'Temple'],
  'tourism.sights.place_of_worship.church': ['教堂', 'Church'],
  'tourism.sights.place_of_worship.cathedral': ['大教堂', 'Cathedral'],
  'tourism.sights.place_of_worship.mosque': ['清真寺', 'Mosque'],
  'tourism.sights.place_of_worship.shrine': ['神社 / 神龛', 'Shrine'],
  'tourism.sights.castle': ['城堡', 'Castle'],
  'tourism.sights.fort': ['要塞', 'Fort'],
  'tourism.sights.memorial': ['纪念地', 'Memorial'],
  'tourism.sights.memorial.monument': ['纪念碑', 'Monument'],
  'tourism.sights.tower': ['塔', 'Tower'],
  'tourism.sights.lighthouse': ['灯塔', 'Lighthouse'],
  'tourism.sights.ruines': ['遗迹', 'Ruins'],
  'tourism.sights.archaeological_site': ['考古遗址', 'Archaeological site'],
  'tourism.sights.bridge': ['桥', 'Bridge'],
  'tourism.sights.building': ['历史建筑', 'Historic building'],
  'tourism.sights.city_hall': ['市政厅', 'City hall'],
  'heritage': ['文化遗产', 'Heritage'],
  'heritage.unesco': ['世界遗产', 'UNESCO site'],
  'entertainment.museum': ['博物馆', 'Museum'],
  'entertainment.culture': ['文化场所', 'Culture'],
  'entertainment.culture.gallery': ['美术馆', 'Gallery'],
  'entertainment.culture.theatre': ['剧院', 'Theatre'],
  'entertainment.culture.arts_centre': ['艺术中心', 'Arts centre'],
  'entertainment.zoo': ['动物园', 'Zoo'],
  'entertainment.aquarium': ['水族馆', 'Aquarium'],
  'leisure.park': ['公园', 'Park'],
  'leisure.park.garden': ['花园', 'Garden'],
  'leisure.park.nature_reserve': ['自然保护区', 'Nature reserve'],
}

const PREFIX: Record<Poi['kind'], string[]> = {
  food: ['catering'],
  cafe: ['catering'],
  stay: ['accommodation'],
  sights: ['heritage', 'tourism', 'entertainment', 'leisure'],
}

/** The most specific known type of a place, e.g. "寺庙" rather than "名胜". */
export function poiType(p: Poi, lang: Lang): string | null {
  const known = p.categories
    .filter((c) => TYPES[c] && PREFIX[p.kind].some((pre) => c.startsWith(pre)))
    .sort((a, b) => b.split('.').length - a.split('.').length)
  const hit = known.find((c) => c !== 'catering.restaurant') ?? known[0]
  return hit ? TYPES[hit][lang === 'zh' ? 0 : 1] : null
}

const CUISINE: Record<string, string> = {
  chinese: '中餐', malaysian: '马来西亚菜', malay: '马来菜', indian: '印度菜', japanese: '日本料理', korean: '韩国料理', thai: '泰国菜',
  vietnamese: '越南菜', indonesian: '印尼菜', italian: '意大利菜', french: '法国菜', western: '西餐', american: '美式', seafood: '海鲜',
  vegetarian: '素食', vegan: '纯素', regional: '地方菜', local: '本地菜', asian: '亚洲菜', international: '国际菜', noodle: '面食',
  ramen: '拉面', sushi: '寿司', pizza: '披萨', burger: '汉堡', coffee_shop: '咖啡', cantonese: '粤菜', hainanese: '海南菜',
  hokkien: '福建菜', teochew: '潮州菜', nyonya: '娘惹菜', peranakan: '娘惹菜', mamak: '嘛嘛档', dim_sum: '点心', barbecue: '烧烤',
  steak_house: '牛排', mediterranean: '地中海菜', middle_eastern: '中东菜', turkish: '土耳其菜', mexican: '墨西哥菜', spanish: '西班牙菜',
  german: '德国菜', greek: '希腊菜', icelandic: '冰岛菜', fish: '鱼料理', curry: '咖喱', dessert: '甜品', cake: '蛋糕', tea: '茶',
  coffee: '咖啡', bubble_tea: '奶茶', breakfast: '早餐', taiwanese: '台湾菜', sichuan: '川菜', hotpot: '火锅', halal: '清真',
}

export function cuisineLabel(c: string, lang: Lang): string {
  const key = c.toLowerCase().replace(/\s+/g, '_')
  if (lang === 'zh' && CUISINE[key]) return CUISINE[key]
  return c.replace(/_/g, ' ')
}

const DAYS_ZH: Record<string, string> = { Mo: '周一', Tu: '周二', We: '周三', Th: '周四', Fr: '周五', Sa: '周六', Su: '周日', PH: '公众假期', off: '休息', closed: '休息' }

/** OpenStreetMap opening_hours, lightly readable ("Mo-Fr 09:00-18:00" → "周一-周五 09:00-18:00"); original kept in English. */
export function readableHours(raw: string, lang: Lang): string {
  if (lang !== 'zh') return raw.replace(/;\s*/g, '; ')
  if (raw.trim() === '24/7') return '24 小时营业'
  return raw.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off|closed)\b/g, (m) => DAYS_ZH[m]).replace(/;\s*/g, '；')
}

/** Opens the place in Google Maps, where reviews, photos and current hours can be checked. */
export function reviewsUrl(name: string, where?: string | null): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, where].filter(Boolean).join(', '))}`
}
