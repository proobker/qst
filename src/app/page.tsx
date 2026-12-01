"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Cpu, HardDrive, Sparkles } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { Logo } from "@/components/logo";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { createLocalProfile, listLocalProfiles, switchLocalProfile } from "@/lib/local-db";
import type { UserProfile } from "@/lib/types";

export default function Home() {
  const router = useRouter();
  const { user, loading } = useLocalApp();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!loading && user) {
      router.replace("/discover");
    }
  }, [loading, user, router]);

  useEffect(() => {
    void listLocalProfiles().then(setProfiles);
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await createLocalProfile({ name: name.trim(), bio });
      router.push("/onboarding");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitch(userId: string) {
    setSubmitting(true);
    try {
      await switchLocalProfile(userId);
      router.push("/discover");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || user) {
    return (
      <div className="flex min-h-[100svh] items-center justify-center bg-background">
        <Logo size="md" />
      </div>
    );
  }

  return (
    <div className="flex min-h-[100svh] items-start justify-center overflow-y-auto bg-background px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:min-h-screen sm:items-center sm:px-4 sm:py-12">
      <main className="w-full max-w-lg space-y-5 rounded-2xl border border-border bg-surface p-5 shadow-xl shadow-primary/10 sm:p-8">
        <header className="flex flex-col items-center gap-3 text-center">
          <Logo size="md" />
          <p className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[0.7rem] font-medium uppercase tracking-wide text-primary">
            <HardDrive size={12} />
            Offline-First · Local AI RPG
          </p>
        </header>

        <p className="text-center text-sm leading-relaxed text-muted">
          Turn real life into an RPG—100% locally on your device. Generate side quests with on-device AI, capture proof
          photos, and level up with your local adventuring party.
        </p>

        <div className="grid grid-cols-2 gap-2 text-xs text-muted">
          <div className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2">
            <HardDrive size={14} className="shrink-0 text-primary" />
            <span>IndexedDB Local Storage</span>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2">
            <Cpu size={14} className="shrink-0 text-accent" />
            <span>On-Device Transformers.js</span>
          </div>
        </div>

        {profiles.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Continue local profile</p>
            <div className="space-y-2">
              {profiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSwitch(p.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-left transition hover:border-primary/60"
                >
                  <div className="flex items-center gap-3">
                    <Avatar name={p.name} src={p.avatar} size="md" />
                    <div>
                      <p className="text-sm font-semibold text-foreground">{p.name}</p>
                      <p className="text-xs text-muted">
                        Level {p.level} · {p.xp} XP
                      </p>
                    </div>
                  </div>
                  <ArrowRight size={16} className="text-primary" />
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <form onSubmit={handleCreate} className="space-y-3 border-t border-border pt-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            <Sparkles size={13} className="text-primary" />
            Create new local adventurer
          </p>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your adventurer name (e.g. Alex)"
            required
          />
          <Textarea
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Short bio (optional)"
            rows={2}
          />
          <Button type="submit" size="lg" className="w-full" disabled={submitting || !name.trim()}>
            {submitting ? "Creating..." : "Start Local Adventure"}
          </Button>
        </form>

        <p className="text-center text-xs leading-5 text-muted">
          All quests, photos, and AI models stay on your device.{" "}
          <Link href="/privacy" className="font-semibold text-primary transition hover:text-primary-hover">
            Privacy Policy
          </Link>
        </p>
      </main>
    </div>
  );
}
