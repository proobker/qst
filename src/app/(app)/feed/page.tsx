"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { PostCard } from "@/components/post-card";
import { AppRail } from "@/components/app-rail";
import { FeedSkeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { getFeed, getFriendLeaderboard, getProfileSummary } from "@/lib/local-db";
import type { FeedPost, LeaderboardEntry, ProfileSummary } from "@/lib/types";

export default function FeedPage() {
  const { user, dbVersion } = useLocalApp();
  const [feed, setFeed] = useState<FeedPost[]>([]);
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void Promise.all([
      getFeed(user.id),
      getProfileSummary(user.id),
      getFriendLeaderboard(user.id),
    ]).then(([f, s, lb]) => {
      if (cancelled) return;
      setFeed(f);
      setSummary(s);
      setLeaderboard(lb);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [user, dbVersion]);

  if (!user || loading) {
    return <FeedSkeleton />;
  }

  const profile = summary?.profile ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,40rem)_18rem] lg:justify-center">
      <div className="space-y-6">
        <PageHeader
          title="Feed"
          subtitle="Quest completions from you and your local adventuring party. Approve or disapprove completions offline."
        />

        <div className="space-y-6">
          {feed.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title="No posts yet"
              description={
                <>
                  Complete a quest or{" "}
                  <Link href="/friends" className="font-semibold text-primary hover:text-primary-hover">
                    add friends
                  </Link>{" "}
                  to fill your feed.
                </>
              }
            />
          ) : null}

          {feed.map((post) => (
            <PostCard key={post.id} post={post} currentUserId={user.id} />
          ))}
        </div>
      </div>

      {profile ? (
        <AppRail profile={profile} leaderboard={leaderboard} ctaHref="/discover" ctaLabel="Discover a quest" />
      ) : null}
    </div>
  );
}
