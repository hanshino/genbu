"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChevronDownIcon, LogInIcon, LogOutIcon, MenuIcon, XIcon } from "lucide-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AccountMenu, AccountMenuCompact } from "@/components/auth/account-menu";
import { AccountUser, IdentityBlock, IdentityTag, loginHref } from "@/components/auth/account";
import { WelcomeBanner } from "@/components/auth/welcome-banner";
import { track } from "@/lib/analytics/track";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import {
  SearchDialog,
  SearchTrigger,
  focusPageSearch,
  useSearchHotkey,
} from "@/components/search/search-command";
import {
  ABOUT_LINK,
  CHANGELOG_LINK,
  HOME_LINK,
  MARKET_LINK,
  NAV_SECTIONS,
  splitSubgroups,
  type NavSection,
} from "@/lib/site-nav";

const navGroups = NAV_SECTIONS;

function isActive(pathname: string, href: string, exact = false) {
  if (exact || href === "/") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function isGroupActive(pathname: string, group: NavSection) {
  if (group.match && isActive(pathname, group.match)) return true;
  return group.items.some((i) => isActive(pathname, i.href, i.exact));
}

export function Navbar({ user }: { user: AccountUser | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // 首頁與 /search 頁面上已有大搜尋框，navbar 不再放一個
  const pageHasSearch = pathname === "/" || pathname === "/search";
  useSearchHotkey(() => (pageHasSearch ? focusPageSearch() : setSearchOpen(true)));

  return (
    <header className="border-border/60 bg-background/80 supports-[backdrop-filter]:bg-background/60 sticky top-0 z-40 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="flex items-baseline gap-2 tracking-tight">
          <span className="font-heading text-primary text-xl font-bold">玄武</span>
          <span className="text-muted-foreground text-xs">Genbu</span>
        </Link>

        <nav className="hidden flex-1 items-center gap-1 text-sm lg:flex">
          <DesktopLink href={HOME_LINK.href} label={HOME_LINK.label} pathname={pathname} />
          {navGroups.map((group) => (
            <DesktopGroup key={group.label} group={group} pathname={pathname} />
          ))}
          <DesktopLink href={MARKET_LINK.href} label={MARKET_LINK.label} pathname={pathname} />
          <DesktopLink
            href={CHANGELOG_LINK.href}
            label={CHANGELOG_LINK.label}
            pathname={pathname}
          />
        </nav>

        <div className="ml-auto hidden items-center gap-2 lg:flex">
          {!pageHasSearch && <SearchTrigger onOpen={() => setSearchOpen(true)} />}
          <DesktopLink
            href={ABOUT_LINK.href}
            label={ABOUT_LINK.label}
            pathname={pathname}
            muted
          />
          <ThemeToggle />
          <AccountMenu user={user} />
        </div>

        <div className="ml-auto flex items-center gap-1 lg:hidden">
          {!pageHasSearch && <SearchTrigger compact onOpen={() => setSearchOpen(true)} />}
          <ThemeToggle />
          <AccountMenuCompact user={user} />

          <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
            <DialogPrimitive.Trigger
              aria-label="開啟選單"
              className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}
            >
              <MenuIcon className="size-5" aria-hidden />
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Backdrop className="data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 fixed inset-0 z-50 bg-black/30 backdrop-blur-sm" />
              <DialogPrimitive.Popup
                aria-label="網站導覽"
                className="border-border/60 bg-background data-open:animate-in data-open:slide-in-from-right data-closed:animate-out data-closed:slide-out-to-right fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col overflow-y-auto border-l p-4 shadow-xl duration-200"
              >
                <div className="mb-4 flex items-center justify-between">
                  <DialogPrimitive.Title className="flex items-baseline gap-2">
                    <span className="font-heading text-primary text-lg font-bold">玄武</span>
                    <span className="text-muted-foreground text-xs">Genbu</span>
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Close
                    aria-label="關閉選單"
                    className="text-muted-foreground focus-visible:ring-ring rounded-sm p-1 opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <XIcon className="size-4" aria-hidden />
                  </DialogPrimitive.Close>
                </div>

                <nav className="flex flex-col gap-4">
                  <MobileLink
                    href={HOME_LINK.href}
                    label={HOME_LINK.label}
                    pathname={pathname}
                    onNavigate={() => setOpen(false)}
                  />

                  {navGroups.map((group) => (
                    <MobileGroup
                      key={group.label}
                      group={group}
                      pathname={pathname}
                      onNavigate={() => setOpen(false)}
                    />
                  ))}

                  <MobileLink
                    href={MARKET_LINK.href}
                    label={MARKET_LINK.label}
                    pathname={pathname}
                    onNavigate={() => setOpen(false)}
                  />

                  <MobileLink
                    href={CHANGELOG_LINK.href}
                    label={CHANGELOG_LINK.label}
                    pathname={pathname}
                    onNavigate={() => setOpen(false)}
                  />

                  <div className="border-border/60 mt-2 border-t pt-3">
                    <MobileLink
                      href={ABOUT_LINK.href}
                      label={ABOUT_LINK.label}
                      pathname={pathname}
                      onNavigate={() => setOpen(false)}
                    />
                  </div>

                  <MobileAccount user={user} onNavigate={() => setOpen(false)} />
                </nav>
              </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
        </div>
      </div>

      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      <WelcomeBanner user={user} />
    </header>
  );
}

function MobileAccount({ user, onNavigate }: { user: AccountUser | null; onNavigate: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);

  if (!user) {
    const query = searchParams.toString();
    const returnTo = pathname === "/login" ? "/" : query ? `${pathname}?${query}` : pathname;
    return (
      <div className="border-border/60 mt-2 border-t pt-3">
        <a
          href={loginHref(returnTo)}
          onClick={() => track("login_start", { source: "navbar_mobile" })}
          className={cn(buttonVariants({ variant: "outline" }), "h-10 w-full gap-1.5 text-base")}
        >
          <LogInIcon aria-hidden />
          登入
        </a>
      </div>
    );
  }

  return (
    <div className="border-border/60 mt-2 border-t pt-3">
      <div className="flex items-center gap-2 px-3 pb-2">
        <IdentityBlock {...user} />
        <span className="flex min-w-0 items-baseline gap-1">
          <span className="truncate font-medium">{user.nickname}</span>
          <IdentityTag tag={user.tag} className="text-xs" />
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <MobileLink href="/me" label="個人設定" pathname={pathname} onNavigate={onNavigate} />
        {user.alerts && (
          <MobileLink
            href="/alerts"
            label="到價通知"
            pathname={pathname}
            onNavigate={onNavigate}
          />
        )}
        <button
          type="button"
          disabled={pending}
          onClick={async () => {
            setPending(true);
            try {
              const response = await fetch("/api/auth/logout", { method: "POST" });
              if (!response.ok) throw new Error("logout failed");
              onNavigate();
              router.replace("/");
              router.refresh();
            } catch {
              setPending(false);
            }
          }}
          className="text-muted-foreground hover:bg-muted hover:text-foreground flex items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-base transition-colors disabled:pointer-events-none disabled:opacity-50"
        >
          <LogOutIcon className="size-4" aria-hidden />
          {pending ? "登出中…" : "登出"}
        </button>
      </div>
    </div>
  );
}

function DesktopLink({
  href,
  label,
  pathname,
  muted = false,
}: {
  href: string;
  label: string;
  pathname: string;
  muted?: boolean;
}) {
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        buttonVariants({
          variant: active ? "secondary" : "ghost",
          size: "sm",
        }),
        muted && !active && "text-muted-foreground",
      )}
    >
      {label}
    </Link>
  );
}

function DesktopGroup({ group, pathname }: { group: NavSection; pathname: string }) {
  const active = isGroupActive(pathname, group);
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger
        className={cn(
          buttonVariants({
            variant: active ? "secondary" : "ghost",
            size: "sm",
          }),
          "data-popup-open:bg-secondary data-popup-open:text-secondary-foreground gap-1",
        )}
      >
        {group.label}
        <ChevronDownIcon
          className="size-3.5 transition-transform duration-150 data-popup-open:rotate-180"
          aria-hidden
        />
      </MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner align="start" sideOffset={6} className="isolate z-50">
          <MenuPrimitive.Popup
            className={cn(
              "bg-popover text-popover-foreground ring-foreground/10 origin-(--transform-origin) min-w-40 rounded-lg p-1.5 shadow-md ring-1 outline-hidden",
              "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95",
              "data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
              "data-[side=bottom]:slide-in-from-top-2",
            )}
          >
            {splitSubgroups(group.items).map((sub) => (
              <MenuPrimitive.Group
                key={sub.label ?? "all"}
                className="border-border/60 not-first:mt-1 not-first:border-t not-first:pt-1"
              >
                {sub.label && (
                  <MenuPrimitive.GroupLabel className="text-muted-foreground px-3 pt-1 pb-0.5 text-xs">
                    {sub.label}
                  </MenuPrimitive.GroupLabel>
                )}
                {sub.items.map((item) => {
                  const itemActive = isActive(pathname, item.href, item.exact);
                  return (
                    <MenuPrimitive.Item
                      key={item.href}
                      render={<Link href={item.href} />}
                      className={cn(
                        "data-highlighted:bg-muted flex cursor-pointer items-center rounded-md px-3 py-1.5 text-sm transition-colors outline-hidden",
                        itemActive && "bg-secondary text-secondary-foreground font-medium",
                      )}
                    >
                      {item.label}
                    </MenuPrimitive.Item>
                  );
                })}
              </MenuPrimitive.Group>
            ))}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}

// 手機抽屜：各組可收合，只預設展開目前所在的那組，不然一打開就是近 30 個連結的長清單。
function MobileGroup({
  group,
  pathname,
  onNavigate,
}: {
  group: NavSection;
  pathname: string;
  onNavigate: () => void;
}) {
  return (
    <Collapsible defaultOpen={isGroupActive(pathname, group)}>
      <CollapsibleTrigger className="group/trigger text-foreground hover:bg-muted flex items-center justify-between rounded-md px-3 py-2.5 text-base font-medium">
        {group.label}
        <ChevronDownIcon
          className="text-muted-foreground size-4 transition-transform duration-150 group-data-panel-open/trigger:rotate-180"
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="flex flex-col gap-1 pt-1 pl-3">
          {splitSubgroups(group.items).map((sub) => (
            <div key={sub.label ?? "all"} className="flex flex-col gap-1">
              {sub.label && (
                <p className="text-muted-foreground px-3 pt-1.5 text-xs">{sub.label}</p>
              )}
              {sub.items.map((item) => (
                <MobileLink
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  exact={item.exact}
                  pathname={pathname}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function MobileLink({
  href,
  label,
  pathname,
  onNavigate,
  exact = false,
}: {
  href: string;
  label: string;
  pathname: string;
  onNavigate: () => void;
  exact?: boolean;
}) {
  const active = isActive(pathname, href, exact);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "rounded-md px-3 py-2.5 text-base transition-colors",
        active
          ? "bg-secondary text-secondary-foreground font-medium"
          : "text-foreground hover:bg-muted",
      )}
    >
      {label}
    </Link>
  );
}
