import type { Metadata } from "next";
import { Geist_Mono, Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { UmamiAnalytics } from "@/components/analytics/umami";
import { NavigationTracker } from "@/lib/nav-history";
import { getCurrentUser } from "@/lib/auth/session";
import { messagingEnabled } from "@/lib/line/messaging";

const notoSansTC = Noto_Sans_TC({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-sans-tc",
  display: "swap",
});

const notoSerifTC = Noto_Serif_TC({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-serif-tc",
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://genbu.hanshino.dev"),
  title: "玄武 · 武林同萌傳資料庫",
  description: "武林同萌傳 (TTHOL) 道具查詢、裝備比較、副本解謎工具",
};

// 主題判斷的唯一來源：繪製前套上主題避免閃白，「跟隨系統」時即時跟 OS 切換、同步其他分頁。
// localStorage "theme"：light | dark | 不存在 = 跟隨系統。
// 對外提供 window.__applyTheme()，theme-toggle.tsx 寫完 localStorage 後呼叫它。
// 首次套用之後的切換會暫停全頁 transition，避免 transition-colors 元件漸變閃爍。
const themeScript = `(function(){try{
var m=matchMedia("(prefers-color-scheme: dark)"),r=document.documentElement,first=true;
function apply(){
  var t=null;try{t=localStorage.getItem("theme")}catch(e){}
  var d=t==="dark"||(t!=="light"&&m.matches),s=null;
  if(!first){s=document.createElement("style");s.textContent="*,*::before,*::after{transition:none!important}";document.head.appendChild(s)}
  first=false;
  r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light";
  if(s){getComputedStyle(r).color;setTimeout(function(){s.remove()},1)}
}
window.__applyTheme=apply;apply();
m.addEventListener("change",apply);
addEventListener("storage",function(e){if(e.key==="theme")apply()});
}catch(e){}})()`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  return (
    <html
      lang="zh-TW"
      suppressHydrationWarning
      className={`${notoSansTC.variable} ${notoSerifTC.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <Navbar
          user={
            user && { nickname: user.nickname, tag: user.tag, alerts: messagingEnabled() }
          }
        />
        <main className="flex-1">{children}</main>
        <Footer />
        <UmamiAnalytics />
        <NavigationTracker />
      </body>
    </html>
  );
}
