"use client";

import { Suspense, useEffect, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocalApp } from "@/components/local-app-provider";
import { LocalAiBanner } from "@/components/local-ai-banner";
import { Avatar } from "@/components/avatar";
import { BadgePill } from "@/components/badge-pill";
import { DeleteAccountSection } from "@/components/delete-account-section";
import { FriendButton } from "@/components/friend-button";
import { StatCard } from "@/components/stat-card";
import { XpBar } from "@/components/xp-bar";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { titleForLevel } from "@/lib/leveling";
import { getFriendRelationship, getProfileSummary, updateProfileBio } from "@/lib/local-db";
import type { FriendStatus, ProfileSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

function ProfileContent() {
  const searchParams = useSearchParams();
  const { user, dbVersion } = useLocalApp();
  const { toast } = useToast();
  const targetUserId = searchParams.get("userId") ?? user?.id ?? null;
  const isOwnProfile = Boolean(user && targetUserId === user.id);

  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [relationship, setRelationship] = useState<{ status: FriendStatus; requestId?: string } | null>(null);
  const [bioInput, setBioInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!targetUserId || !user) return;
    let cancelled = false;
    void Promise.all([
      getProfileSummary(targetUserId),
      !isOwnProfile ? getFriendRelationship(user.id, targetUserId) : Promise.resolve(null),
    ]).then(([s, rel]) => {
      if (cancelled) return;
      setSummary(s);
      setRelationship(rel);
      setBioInput(s.profile?.bio ?? "");
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [targetUserId, user, isOwnProfile, dbVersion]);

  if (!user || loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  if (!summary?.profile) {
    return (
      <Card className="p-6 text-sm text-muted">
        Profile not found.{" "}
        <Link href="/profile" className="text-primary underline">
          Return to your profile
        </Link>
      </Card>
    );
  }

  const profile = summary.profile;

  function handleBioSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !isOwnProfile) return;
    startTransition(async () => {
      await updateProfileBio(user.id, bioInput);
      toast("Bio updated locally!", "success");
    });
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="h-24 bg-gradient-to-r from-primary/30 via-accent/20 to-primary/30" />
        <div className="relative px-6 pb-6">
          <div className="-mt-12 flex items-end justify-between gap-4">
            <Avatar name={profile.name} src={profile.avatar} size="xl" />
            {!isOwnProfile && relationship ? (
              <FriendButton friendId={profile.id} status={relationship.status} requestId={relationship.requestId} />
            ) : null}
          </div>
          <h1 className="mt-4 text-2xl font-bold text-foreground">{profile.name}</h1>
          <p className="text-sm text-muted">
            Level {profile.level} · {titleForLevel(profile.level)}
          </p>
          {profile.bio ? <p className="mt-2 text-sm text-foreground">{profile.bio}</p> : null}

          {isOwnProfile ? (
            <>
              <Link
                href="/onboarding"
                className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "mt-4")}
              >
                Update hobbies & location
              </Link>

              <form onSubmit={handleBioSave} className="mt-4 space-y-2">
                <label htmlFor="bio" className="text-xs font-medium uppercase tracking-wide text-muted">
                  Edit bio
                </label>
                <Textarea
                  id="bio"
                  name="bio"
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  placeholder="Tell others about your adventures..."
                />
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving..." : "Save bio"}
                </Button>
              </form>
            </>
          ) : null}
        </div>
      </section>

      {isOwnProfile ? <LocalAiBanner /> : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Level" value={profile.level} subtext={titleForLevel(profile.level)} />
        <StatCard label="XP" value={profile.xp} />
        <StatCard label="Friends" value={summary.friendsCount} />
        <StatCard label="Quests completed" value={summary.completedQuests.length} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">XP Progress</h2>
          <XpBar xp={profile.xp} level={profile.level} className="mt-4" />
        </Card>

        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Badges</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {summary.badges.length === 0 ? (
              <p className="text-sm text-muted">No badges yet. Complete quests to earn them.</p>
            ) : (
              summary.badges.map((badge) => <BadgePill key={badge.id} name={badge.name} icon={badge.icon} />)
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Completed quests</h2>
          <div className="mt-4 space-y-2">
            {summary.completedQuests.length === 0 ? (
              <p className="text-sm text-muted">No completed quests yet.</p>
            ) : (
              summary.completedQuests.map((entry) => {
                const quest = entry.quests as { title?: string; category?: string; xp_reward?: number } | null;
                return (
                  <div key={entry.id} className="rounded-lg border border-border px-4 py-3">
                    <p className="text-sm font-semibold text-foreground">{quest?.title ?? "Quest"}</p>
                    <p className="text-xs text-muted">
                      {quest?.category} · {quest?.xp_reward} XP
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card className="p-6">
          <h2 className="text-lg font-semibold text-foreground">Quest posts</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {summary.posts.length === 0 ? (
              <p className="text-sm text-muted">No quest posts yet.</p>
            ) : (
              summary.posts.map((post) => (
                <div key={String(post.id)} className="overflow-hidden rounded-lg border border-border bg-background">
                  <div className="relative aspect-[4/3] w-full">
                    <Image
                      src={String(post.image_url)}
                      alt={String(post.caption ?? "Quest post")}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  </div>
                  <p className="p-2.5 text-xs text-foreground">{String(post.caption ?? "")}</p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {isOwnProfile ? <DeleteAccountSection email={profile.email} /> : null}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner /></div>}>
      <ProfileContent />
    </Suspense>
  );
}
