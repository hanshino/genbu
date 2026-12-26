/**
 * 排行表在窄螢幕藏起來的欄。不用 display:none（hidden sm:table-cell）：
 * 展開列的 colSpan 會把藏起來的欄算進去，table-fixed 就多出沒寬度設定的「幽靈欄」，
 * 名稱欄被擠到只剩 44px。改成收成 0 寬、內容藏起來，欄數在任何寬度都一樣。
 * 用法：th / td 加這個 class，裡面的內容包 `hidden sm:inline`（或 md:）。
 */
export const COLLAPSE_SM = "w-0 px-0 sm:w-12 sm:px-2";
export const COLLAPSE_MD = "w-0 px-0 md:w-11 md:px-2";
export const COLLAPSE_XL = "w-0 px-0 xl:w-[9.5rem] xl:px-2";
