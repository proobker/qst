"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocalApp } from "@/components/local-app-provider";
import { QuestCalendar } from "@/components/quest-calendar";
import { Spinner } from "@/components/ui/spinner";
import { getMonthlyQuestCalendar } from "@/lib/local-db";
import type { MonthlyQuestCalendar } from "@/lib/types";

function StreakContent() {
  const searchParams = useSearchParams();
  const { user, dbVersion } = useLocalApp();
  const month = searchParams.get("month") ?? undefined;
  const day = searchParams.get("day") ?? undefined;
  const [calendar, setCalendar] = useState<MonthlyQuestCalendar | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void getMonthlyQuestCalendar(user.id, { month, day }).then((cal) => {
      if (!cancelled) setCalendar(cal);
    });
    return () => {
      cancelled = true;
    };
  }, [user, month, day, dbVersion]);

  if (!user || !calendar) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  return <QuestCalendar calendar={calendar} />;
}

export default function StreakPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner /></div>}>
      <StreakContent />
    </Suspense>
  );
}
