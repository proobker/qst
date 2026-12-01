"use client";

import { useTransition } from "react";
import { useLocalApp } from "@/components/local-app-provider";
import {
  acceptFriendRequest,
  cancelFriendRequest,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
} from "@/lib/local-db";
import { FriendStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type FriendButtonProps = {
  friendId: string;
  status: FriendStatus;
  requestId?: string;
  className?: string;
};

export function FriendButton({ friendId, status, requestId, className }: FriendButtonProps) {
  const { user } = useLocalApp();
  const [pending, startTransition] = useTransition();

  if (!user) return null;

  if (status === "friends") {
    return (
      <Button
        type="button"
        variant="secondaryDanger"
        size="sm"
        disabled={pending}
        onClick={() => startTransition(() => void removeFriend(user.id, friendId))}
        className={cn("min-h-11", className)}
      >
        Remove friend
      </Button>
    );
  }

  if (status === "pending_sent" && requestId) {
    return (
      <Button
        type="button"
        variant="accent"
        size="sm"
        disabled={pending}
        onClick={() => startTransition(() => void cancelFriendRequest(user.id, requestId))}
        className={cn("min-h-11", className)}
      >
        Request sent
      </Button>
    );
  }

  if (status === "pending_received" && requestId) {
    return (
      <div className={cn("flex gap-2", className)}>
        <Button
          type="button"
          variant="success"
          size="sm"
          disabled={pending}
          onClick={() => startTransition(() => void acceptFriendRequest(user.id, requestId))}
          className="min-h-11"
        >
          Accept
        </Button>
        <Button
          type="button"
          variant="secondaryDanger"
          size="sm"
          disabled={pending}
          onClick={() => startTransition(() => void rejectFriendRequest(user.id, requestId))}
          className="min-h-11"
        >
          Decline
        </Button>
      </div>
    );
  }

  return (
    <Button
      type="button"
      size="sm"
      disabled={pending}
      onClick={() => startTransition(() => void sendFriendRequest(user.id, friendId))}
      className={cn("min-h-11", className)}
    >
      Add friend
    </Button>
  );
}
