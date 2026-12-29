// jsdom 沒有這幾個方法，排行表的捲動、翻牌動畫與窄螢幕判斷會用到。
window.matchMedia = ((media: string) => ({
  matches: false,
  media,
  addEventListener: () => {},
  removeEventListener: () => {},
})) as unknown as typeof window.matchMedia;
Element.prototype.scrollIntoView = () => {};
Element.prototype.animate = () => ({}) as Animation;
