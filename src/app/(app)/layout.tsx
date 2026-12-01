"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocalApp } from "@/components/local-app-provider";
import { AppNav } from "@/components/nav";
import { LevelUpProvider } from "@/components/level-up-provider";
import { TimezoneCapture } from "@/components/timezone-capture";
import { ToastProvider } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import {
  getNotifications,
  getPendingLevelUp,
  getUnreadNotificationCount,
} from "@/lib/local-db";
import type { LevelUpCelebration } from "@/lib/level-up";
import type { Notification } from "@/lib/types";

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const router = useRouter();
  const { user, loading, dbVersion } = useLocalApp();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingLevelUp, setPendingLevelUp] = useState<LevelUpCelebration | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/");
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void Promise.all([
      getNotifications(user.id),
      getUnreadNotificationCount(user.id),
      getPendingLevelUp(user.id),
    ]).then(([notifs, unread, lvl]) => {
      if (cancelled) return;
      setNotifications(notifs);
      setUnreadCount(unread);
      setPendingLevelUp(lvl);
    });
    return () => {
      cancelled = true;
    };
  }, [user, dbVersion]);

  if (loading || !user) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-background">
        <Spinner />
      </div>
    );
  }

  return (
    <ToastProvider>
      <LevelUpProvider initialCelebration={pendingLevelUp}>
        <div className="min-h-[100svh] pb-[calc(4rem+env(safe-area-inset-bottom))] sm:min-h-screen sm:pb-0">
          <AppNav notifications={notifications} unreadCount={unreadCount} />
          <TimezoneCapture currentTimezone={user.timezone} />
          <main className="mx-auto w-full max-w-6xl px-3 py-4 page-enter sm:px-4 sm:py-6">{children}</main>
        </div>
      </LevelUpProvider>
    </ToastProvider>
  );
}
