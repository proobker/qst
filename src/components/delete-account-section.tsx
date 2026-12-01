"use client";

import { AlertTriangle, Trash2 } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteLocalAccount } from "@/lib/local-db";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function DeleteAccountSection({ email }: { email: string }) {
  const router = useRouter();
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [pending, setPending] = useState(false);
  const normalizedEmail = email.trim().toLowerCase();
  const canSubmit = normalizedEmail.length > 0 && confirmationEmail.trim().toLowerCase() === normalizedEmail;

  async function handleDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || pending) return;
    setPending(true);
    try {
      await deleteLocalAccount();
      router.push("/");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card variant="danger" className="p-6">
      <div className="flex items-start gap-3">
        <div className="rounded-lg border border-danger/40 bg-danger/15 p-2 text-red-200">
          <AlertTriangle aria-hidden="true" className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-red-100">Reset local data</h2>
          <p className="mt-2 text-sm leading-6 text-red-100/80">
            This permanently deletes local IndexedDB data for {email}, including profile data, quests, posts, votes,
            friendships, badges, and proof uploads. This cannot be undone.
          </p>

          <form onSubmit={handleDelete} className="mt-4 space-y-3">
            <label htmlFor="delete-account-confirmation-email" className="block space-y-2">
              <span className="text-xs font-medium uppercase tracking-wide text-red-100/80">
                Confirm local handle
              </span>
              <Input
                id="delete-account-confirmation-email"
                name="confirmationEmail"
                type="text"
                value={confirmationEmail}
                onChange={(event) => setConfirmationEmail(event.target.value)}
                placeholder={email}
                required
                className="border-danger/40 font-semibold focus:border-danger sm:max-w-xs"
              />
            </label>

            <Button type="submit" variant="danger" size="md" disabled={!canSubmit || pending}>
              <Trash2 aria-hidden="true" className="size-4" />
              {pending ? "Deleting..." : "Delete local data"}
            </Button>
          </form>
        </div>
      </div>
    </Card>
  );
}
