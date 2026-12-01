"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocalApp } from "@/components/local-app-provider";
import { LocalAiBanner } from "@/components/local-ai-banner";
import { QuestSwipeDeck } from "@/components/quest-swipe-deck";
import { AppRail } from "@/components/app-rail";
import { DiscoverSkeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/ui/page-header";
import { buttonVariants } from "@/components/ui/button";
import { MIN_FRIENDS_REQUIRED } from "@/lib/constants";
import {
  getDiscoveryQuest,
  getFriendCount,
  getFriendLeaderboard,
  getOnboardingState,
  getProfileSummary,
  type DiscoveryAssignment,
} from "@/lib/local-db";
import type { LeaderboardEntry, ProfileSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function DiscoverPage() {
  const { user, dbVersion } = useLocalApp();
  const [loading, setLoading] = useState(true);
  const [onboardingComplete, setOnboardingComplete] = useState(false);
  const [friendCount, setFriendCount] = useState(0);
  const [assignments, setAssignments] = useState<DiscoveryAssignment[]>([]);
  const [modelUsed, setModelUsed] = useState("local-procedural-v1");
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    void (async () => {
      try {
        const [onboarding, fCount] = await Promise.all([
          getOnboardingState(user.id),
          getFriendCount(user.id),
        ]);
        if (cancelled) return;
        setOnboardingComplete(onboarding.complete);
        setFriendCount(fCount);

        if (!onboarding.complete || fCount < MIN_FRIENDS_REQUIRED) {
          return;
        }

        const [discovery, profSummary, lb] = await Promise.all([
          getDiscoveryQuest(user.id),
          getProfileSummary(user.id),
          getFriendLeaderboard(user.id),
        ]);
        if (cancelled) return;
        setAssignments(discovery.assignments);
        setModelUsed(discovery.model);
        setSummary(profSummary);
        setLeaderboard(lb);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, dbVersion]);

  if (!user || loading) {
    return <DiscoverSkeleton />;
  }

  if (!onboardingComplete) {
    return (
      <div className="space-y-4">
        <LocalAiBanner />
        <div className="rounded-xl border border-accent/40 bg-accent/10 p-6">
          <h1 className="text-xl font-semibold text-accent">Finish onboarding first</h1>
          <p className="mt-2 text-sm text-muted">
            Choose your hobbies and location so local AI can generate relevant real-world quests.
          </p>
          <Link href="/onboarding" className={cn(buttonVariants({ size: "md" }), "mt-4")}>
            Complete onboarding
          </Link>
        </div>
      </div>
    );
  }

  if (friendCount < MIN_FRIENDS_REQUIRED) {
    return (
      <div className="space-y-4">
        <LocalAiBanner />
        <div className="rounded-xl border border-accent/40 bg-accent/10 p-6">
          <h1 className="text-xl font-semibold text-accent">Add a friend first</h1>
          <p className="mt-2 text-sm text-muted">
            You need at least {MIN_FRIENDS_REQUIRED} party member before you can discover quests. Companions verify
            your completions locally in the feed.
          </p>
          <Link href="/friends?tab=find" className={cn(buttonVariants({ size: "md" }), "mt-4")}>
            Find companions
          </Link>
        </div>
      </div>
    );
  }

  const questStack = assignments.map((assignment) => ({
    userQuestId: assignment.id,
    quest: {
      id: assignment.quest_id,
      title: assignment.quests.title,
      description: assignment.quests.description,
      difficulty: assignment.quests.difficulty,
      xp_reward: assignment.quests.xp_reward,
      estimated_time: assignment.quests.estimated_time,
      category: assignment.quests.category,
      badge_reward: assignment.quests.badge_reward,
    },
  }));

  const profile = summary?.profile ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,40rem)_18rem] lg:justify-center">
      <div className="space-y-5">
        <PageHeader
          title="Discover"
          subtitle={`Generated offline via ${modelUsed}. Swipe right to accept or left to skip.`}
        />
        <LocalAiBanner />
        <QuestSwipeDeck quests={questStack} />
      </div>

      {profile ? (
        <AppRail profile={profile} leaderboard={leaderboard} ctaHref="/quests" ctaLabel="Active quests" />
      ) : null}
    </div>
  );
}
