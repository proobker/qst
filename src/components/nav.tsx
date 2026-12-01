"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays, Compass, Flag, LogOut, ScrollText, UserRound, Users } from "lucide-react";
import { signOutLocal } from "@/lib/local-db";
import { Logo } from "@/components/logo";
import { NotificationBell } from "@/components/notification-bell";
import { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

type AppNavProps = {
  notifications: Notification[];
  unreadCount: number;
};

export function AppNav({ notifications, unreadCount }: AppNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const handleSignOut = async () => {
    await signOutLocal();
    router.push("/");
  };
  const links = [
    { href: "/discover", label: "Discover", icon: Compass },
    { href: "/quests", label: "Quest", icon: Flag },
    { href: "/streak", label: "Streak", icon: CalendarDays },
    { href: "/feed", label: "Feed", icon: ScrollText },
    { href: "/friends", label: "Friends", icon: Users },
    { href: "/profile", label: "Profile", icon: UserRound },
  ];
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
<header className="sticky top-0 z-30 border-b border-border bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-3 py-2.5 sm:px-4 sm:py-3">
          <Logo href="/discover" size="sm" />
          <nav className="hidden flex-1 items-center justify-center gap-1 lg:flex">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive(link.href) ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition",
                  isActive(link.href)
                    ? "bg-primary/10 text-primary"
                    : "text-muted hover:bg-surface-hover hover:text-primary",
                )}
              >
                <link.icon size={16} />
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <NotificationBell notifications={notifications} unreadCount={unreadCount} />
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Switch profile"
              className="inline-flex size-11 items-center justify-center rounded-full border border-border text-muted transition hover:border-primary hover:text-primary sm:hidden"
            >
              <LogOut size={18} />
              <span className="sr-only">Switch profile</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="hidden items-center gap-2 rounded-full border border-border px-3 py-1.5 text-sm font-medium text-muted transition hover:border-primary hover:text-primary sm:inline-flex"
            >
              <LogOut size={14} />
              Switch profile
            </button>
          </div>
        </div>
        <nav className="mx-auto hidden max-w-6xl flex-wrap items-center gap-2 px-4 pb-3 sm:flex lg:hidden">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition hover:border-primary hover:text-primary",
                isActive(link.href)
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted",
              )}
            >
              <link.icon size={14} />
              {link.label}
            </Link>
          ))}
        </nav>
      </header>

      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md sm:hidden">
<div className="mx-auto flex max-w-6xl items-stretch justify-around gap-1 px-1.5 py-1">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={isActive(link.href) ? "page" : undefined}
                className={cn(
                  "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-medium transition hover:text-primary",
                  isActive(link.href) ? "bg-primary/10 text-primary" : "text-muted",
                )}
              >
                <link.icon size={20} />
                {link.label}
              </Link>
            ))}
          </div>
      </nav>
    </>
  );
}
