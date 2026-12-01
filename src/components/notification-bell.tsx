"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { markNotificationsRead } from "@/lib/local-db";
import { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";

type NotificationBellProps = {
  notifications: Notification[];
  unreadCount: number;
};

function notificationLink(notification: Notification): string {
  switch (notification.type) {
    case "friend_request":
    case "friend_accepted":
      return "/friends";
    case "like":
    case "approval":
      return "/feed";
    case "level_up":
      return "/profile";
    default:
      return "/feed";
  }
}

export function NotificationBell({ notifications, unreadCount }: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { user } = useLocalApp();

  async function handleMarkAllRead() {
    if (!user) return;
    await markNotificationsRead(user.id);
  }

  async function handleNotificationClick(notification: Notification) {
    setOpen(false);
    if (user && !notification.read) {
      await markNotificationsRead(user.id);
    }
    router.push(notificationLink(notification));
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex size-11 items-center justify-center rounded-full border border-border text-muted transition hover:border-primary hover:text-primary"
        aria-label="Notifications"
      >
        <Bell size={18} />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-background">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
            aria-label="Close notifications"
          />
          <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-border bg-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="text-sm font-semibold text-foreground">Notifications</h3>
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-xs font-medium text-primary hover:text-primary-hover"
                >
                  Mark all read
                </button>
              ) : null}
            </div>
            <div className="max-h-80 overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-muted">No notifications yet.</p>
              ) : (
                notifications.map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => void handleNotificationClick(notification)}
                    className={cn(
                      "block w-full border-b border-border px-4 py-3 text-left text-sm transition hover:bg-surface-hover",
                      !notification.read && "bg-primary/5",
                    )}
                  >
                    <p className="text-foreground">{notification.message}</p>
                    <p className="mt-1 text-xs text-muted">
                      {new Date(notification.created_at).toLocaleString()}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
