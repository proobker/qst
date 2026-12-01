"use client";

import { Suspense, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Trophy } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { Avatar } from "@/components/avatar";
import { FriendButton } from "@/components/friend-button";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  getFriendLeaderboard,
  getFriendRequests,
  getFriends,
  rejectFriendRequest,
  removeFriend,
  searchUsers,
} from "@/lib/local-db";
import { titleForLevel } from "@/lib/leveling";
import type { FriendRequest, FriendStatus, LeaderboardEntry, UserProfile } from "@/lib/types";

function FriendsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, dbVersion } = useLocalApp();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const tab = searchParams.get("tab") ?? "friends";

  const [friends, setFriends] = useState<UserProfile[]>([]);
  const [requests, setRequests] = useState<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>({
    incoming: [],
    outgoing: [],
  });
  const [searchResults, setSearchResults] = useState<Array<UserProfile & { status: FriendStatus; requestId?: string }>>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void Promise.all([
      getFriends(user.id),
      getFriendRequests(user.id),
      searchUsers(user.id, query),
      getFriendLeaderboard(user.id),
    ]).then(([f, r, s, lb]) => {
      if (cancelled) return;
      setFriends(f);
      setRequests(r);
      setSearchResults(s);
      setLeaderboard(lb);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [user, query, dbVersion]);

  if (!user || loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  const tabs = [
    { id: "friends", label: "Friends", count: friends.length },
    { id: "requests", label: "Requests", count: requests.incoming.length + requests.outgoing.length },
    { id: "find", label: "Find People", count: null },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Friends"
        subtitle="Build your local adventuring party with offline companions."
      />

      <Card className="p-6">
        <div className="flex items-center gap-2">
          <Trophy size={18} className="text-accent" />
          <h2 className="text-lg font-semibold text-foreground">Overall leaderboard</h2>
        </div>
        <div className="mt-4 space-y-3">
          {leaderboard.length === 0 ? (
            <p className="text-sm text-muted">Add friends to compare overall quest progress.</p>
          ) : null}
          {leaderboard.map((entry) => (
            <div
              key={entry.userId}
              className={`grid gap-3 rounded-lg border px-4 py-3 sm:grid-cols-[auto_1fr_auto] sm:items-center ${
                entry.userId === user.id ? "border-primary/50 bg-primary/5" : "border-border"
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-sm font-bold text-foreground">
                  {entry.rank}
                </span>
                <Avatar name={entry.name} src={entry.avatar} size="md" />
                <div>
                  <Link href={entry.userId === user.id ? "/profile" : `/profile?userId=${encodeURIComponent(entry.userId)}`}>
                    <p className="text-sm font-semibold text-foreground">
                      {entry.name}
                      {entry.userId === user.id ? " (you)" : ""}
                    </p>
                  </Link>
                  <p className="text-xs text-muted">
                    Level {entry.level} - {titleForLevel(entry.level)}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-3">
                <span className="rounded-lg border border-border bg-background px-2 py-1">{entry.xp} XP</span>
                <span className="rounded-lg border border-border bg-background px-2 py-1">
                  {entry.completedCount} completed
                </span>
                <span className="rounded-lg border border-border bg-background px-2 py-1">
                  {entry.approvalsGiven} approvals
                </span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => router.replace(`/friends?tab=${item.id}${query ? `&q=${encodeURIComponent(query)}` : ""}`)}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              tab === item.id
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted hover:border-primary hover:text-primary"
            }`}
          >
            {item.label}
            {item.count !== null ? ` (${item.count})` : ""}
          </button>
        ))}
      </div>

      {tab === "friends" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {friends.length === 0 ? (
            <Card className="p-6 text-sm text-muted">No friends yet. Check the Find People tab.</Card>
          ) : null}
          {friends.map((friend) => (
            <Card key={friend.id} className="flex items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <Avatar name={friend.name} src={friend.avatar} size="md" />
                <div>
                  <Link href={`/profile?userId=${encodeURIComponent(friend.id)}`} className="font-semibold text-foreground hover:text-primary">
                    {friend.name}
                  </Link>
                  <p className="text-xs text-muted">
                    Level {friend.level} · {titleForLevel(friend.level)}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondaryDanger"
                size="sm"
                disabled={pending}
                onClick={() => startTransition(() => void removeFriend(user.id, friend.id))}
              >
                Remove
              </Button>
            </Card>
          ))}
        </div>
      ) : null}

      {tab === "requests" ? (
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Incoming</h3>
            {requests.incoming.length === 0 ? (
              <Card className="p-4 text-sm text-muted">No incoming requests.</Card>
            ) : (
              requests.incoming.map((req) => (
                <Card key={req.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={req.senderName ?? "Adventurer"} src={req.senderAvatar ?? null} size="md" />
                    <span className="font-semibold text-foreground">{req.senderName}</span>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="success"
                      size="sm"
                      disabled={pending}
                      onClick={() => startTransition(() => void acceptFriendRequest(user.id, req.id))}
                    >
                      Accept
                    </Button>
                    <Button
                      type="button"
                      variant="secondaryDanger"
                      size="sm"
                      disabled={pending}
                      onClick={() => startTransition(() => void rejectFriendRequest(user.id, req.id))}
                    >
                      Decline
                    </Button>
                  </div>
                </Card>
              ))
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Outgoing</h3>
            {requests.outgoing.length === 0 ? (
              <Card className="p-4 text-sm text-muted">No outgoing requests.</Card>
            ) : (
              requests.outgoing.map((req) => (
                <Card key={req.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={req.receiverName ?? "Adventurer"} src={req.receiverAvatar ?? null} size="md" />
                    <span className="font-semibold text-foreground">{req.receiverName}</span>
                  </div>
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    disabled={pending}
                    onClick={() => startTransition(() => void cancelFriendRequest(user.id, req.id))}
                  >
                    Cancel
                  </Button>
                </Card>
              ))
            )}
          </div>
        </div>
      ) : null}

      {tab === "find" ? (
        <div className="space-y-4">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search local companions by name or bio..."
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {searchResults.map((person) => (
              <Card key={person.id} className="flex items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3">
                  <Avatar name={person.name} src={person.avatar} size="md" />
                  <div>
                    <Link href={`/profile?userId=${encodeURIComponent(person.id)}`} className="font-semibold text-foreground hover:text-primary">
                      {person.name}
                    </Link>
                    <p className="text-xs text-muted">
                      Level {person.level} · {person.bio ?? "Local adventurer"}
                    </p>
                  </div>
                </div>
                <FriendButton friendId={person.id} status={person.status} requestId={person.requestId} />
              </Card>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function FriendsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner /></div>}>
      <FriendsContent />
    </Suspense>
  );
}
