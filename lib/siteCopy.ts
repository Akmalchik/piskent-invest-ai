export const SITE_NAME = 'Piskent Geo AI';
export const PUBLIC_LANGUAGES = ['uz', 'ru', 'en', 'zh'] as const;
export type SiteLanguage = typeof PUBLIC_LANGUAGES[number];

export function readSiteLanguage(search: string): SiteLanguage {
  const value = new URLSearchParams(search).get('lang');
  return value === 'ru' || value === 'en' || value === 'zh' ? value : 'uz';
}

export const publicUi = {
  uz: {
    footer: 'Piskent tumanidagi investitsiya obyektlari, yer maydonlari va binolar haqida ma’lumot portali.',
    heroMap: 'Piskent tumanining 3D xaritasi', mapLoading: 'Xarita yuklanmoqda…',
    mapStyle: 'Xarita turi', fallback: 'Ma’lumotlar bazasi vaqtincha ishlamayapti. Zaxira ma’lumotlar ko‘rsatilmoqda.',
    unavailable: 'Xaritadagi obyektlarni yuklab bo‘lmadi.', navigation: 'Asosiy navigatsiya', language: 'Til',
    openMenu: 'Menyuni ochish', closeMenu: 'Menyuni yopish', bank: 'Bank',
  },
  ru: {
    footer: 'Портал об инвестиционных объектах, земельных участках и зданиях Пискентского района.',
    heroMap: 'Трёхмерная карта Пискентского района', mapLoading: 'Загрузка карты…',
    mapStyle: 'Вид карты', fallback: 'База временно недоступна. Показаны резервные данные.',
    unavailable: 'Не удалось загрузить объекты карты.', navigation: 'Основная навигация', language: 'Язык',
    openMenu: 'Открыть меню', closeMenu: 'Закрыть меню', bank: 'Банк',
  },
  en: {
    footer: 'Information on investment properties, land plots and buildings in Piskent district.',
    heroMap: '3D map of Piskent district', mapLoading: 'Loading the map…',
    mapStyle: 'Map style', fallback: 'The database is temporarily unavailable. Backup data is shown.',
    unavailable: 'Could not load properties on the map.', navigation: 'Main navigation', language: 'Language',
    openMenu: 'Open menu', closeMenu: 'Close menu', bank: 'Bank',
  },
  zh: {
    footer: '提供皮斯肯特区投资项目、地块和建筑物信息的门户网站。',
    heroMap: '皮斯肯特区三维地图', mapLoading: '正在加载地图…',
    mapStyle: '地图样式', fallback: '数据库暂时不可用，当前显示备用数据。',
    unavailable: '无法加载地图上的项目。', navigation: '主导航', language: '语言',
    openMenu: '打开菜单', closeMenu: '关闭菜单', bank: '银行',
  },
} as const;
