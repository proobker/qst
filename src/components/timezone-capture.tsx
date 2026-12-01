"use client";

import { useEffect } from "react";
import { useLocalApp } from "@/components/local-app-provider";
import { updateTimezone } from "@/lib/local-db";

type TimezoneCaptureProps = {
  currentTimezone: string;
};

export function TimezoneCapture({ currentTimezone }: TimezoneCaptureProps) {
  const { user } = useLocalApp();

  useEffect(() => {
    if (!user) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timezone || timezone === currentTimezone) {
      return;
    }

    void updateTimezone(user.id, timezone);
  }, [currentTimezone, user]);

  return null;
}
