/**
 * The starter checklist the app writes (same list as the server's template), so an item added in one
 * language reads in the other after switching 中文 / EN. Anything the user typed is shown as typed.
 */
const PAIRS: Array<[string, string]> = [
  ['护照（检查有效期是否超过 6 个月）', 'Passport (valid for 6+ months)'],
  ['签证或入境许可', 'Visa or entry permit'],
  ['证件复印件 / 照片备份', 'Copies / photos of documents'],
  ['机票确认单', 'Flight confirmation'],
  ['住宿预订确认', 'Accommodation booking'],
  ['旅行保险', 'Travel insurance'],
  ['当地货币或可用的银行卡', 'Local cash or a card that works abroad'],
  ['告知银行出境刷卡', 'Tell your bank you are travelling'],
  ['常用药品', 'Personal medicines'],
  ['手机充电器和充电宝', 'Phone charger and power bank'],
  ['转换插头', 'Plug adapter'],
  ['当地 SIM 卡或漫游 / eSIM', 'Local SIM, roaming or eSIM'],
  ['换洗衣物（按天气准备）', 'Clothes for the forecast weather'],
  ['洗漱用品', 'Toiletries'],
  ['查看目的地天气预报', 'Check the weather forecast'],
  ['离线地图和行程下载到手机', 'Download offline maps and the itinerary'],
]
const toEn = new Map(PAIRS)
const toZh = new Map(PAIRS.map(([zh, en]) => [en, zh]))

export function checklistTitle(title: string, lang: 'zh' | 'en'): string {
  return (lang === 'en' ? toEn.get(title) : toZh.get(title)) ?? title
}
