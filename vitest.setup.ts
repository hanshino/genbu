import "@testing-library/jest-dom/vitest";

// jsdom 沒有 ResizeObserver；量不到尺寸，圖表只渲染外圍的文字。
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
