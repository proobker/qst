"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocalApp } from "@/components/local-app-provider";
import { HobbyPicker } from "@/components/hobby-picker";
import { Logo } from "@/components/logo";
import { LocationPicker } from "@/components/location-picker";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { completeOnboarding, getOnboardingState, listHobbies } from "@/lib/local-db";

export default function OnboardingPage() {
  const router = useRouter();
  const { user, dbVersion } = useLocalApp();
  const [hobbies, setHobbies] = useState<Array<{ id: number; name: string }>>([]);
  const [onboarding, setOnboarding] = useState<Awaited<ReturnType<typeof getOnboardingState>> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void Promise.all([listHobbies(), getOnboardingState(user.id)]).then(([h, o]) => {
      if (cancelled) return;
      setHobbies(h);
      setOnboarding(o);
    });
    return () => {
      cancelled = true;
    };
  }, [user, dbVersion]);

  if (!user || !onboarding) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  const isUpdating = onboarding.complete;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user || saving) return;
    setError(null);
    setSaving(true);
    try {
      const formData = new FormData(e.currentTarget);
      const hobbyIds = formData
        .getAll("hobbies")
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n));
      const latRaw = formData.get("latitude");
      const lngRaw = formData.get("longitude");
      const latitude = latRaw ? Number(latRaw) : null;
      const longitude = lngRaw ? Number(lngRaw) : null;
      const locationEnabled = latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude);

      const res = await completeOnboarding(user.id, {
        hobbyIds,
        customHobbies: [],
        locationEnabled,
        latitude: locationEnabled ? latitude : null,
        longitude: locationEnabled ? longitude : null,
      });

      if (!res.ok) {
        setError(res.error ?? "Could not save onboarding.");
        return;
      }
      router.push("/discover");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <Logo size="md" className="mb-4" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {isUpdating ? "Update onboarding" : "Onboarding"}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {isUpdating
            ? "Update your hobbies and location so qst can tune future local AI quest discovery."
            : "Search and select hobbies, then set your location on the map so qst can generate nearby quests offline."}
        </p>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border border-border bg-surface p-6 shadow-card">
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">Step 1 — Choose hobbies</h2>
          <HobbyPicker hobbies={hobbies} defaultSelectedIds={onboarding.selectedHobbyIds} />
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">Step 2 — Set your location</h2>
          <LocationPicker defaultLatitude={onboarding.latitude} defaultLongitude={onboarding.longitude} />
        </section>

        {error ? (
          <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
        ) : null}

        <Button type="submit" size="lg" disabled={saving}>
          {saving ? "Saving..." : isUpdating ? "Save changes" : "Save onboarding"}
        </Button>
      </form>

      {onboarding.complete ? (
        <div className="rounded-xl border border-success/40 bg-success/10 p-4 text-sm text-success">
          Onboarding complete. Continue to{" "}
          <Link href="/discover" className="font-semibold underline">
            quest discovery
          </Link>
          .
        </div>
      ) : null}
    </div>
  );
}
