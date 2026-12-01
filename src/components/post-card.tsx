"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, useTransition } from "react";
import { Pencil, ThumbsDown, ThumbsUp } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { Avatar } from "@/components/avatar";
import { ImageEditor } from "@/components/image-editor";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { updatePostImage, voteOnPost } from "@/lib/local-db";
import { FeedPost } from "@/lib/types";
import { cn } from "@/lib/utils";

type PostCardProps = {
  post: FeedPost;
  currentUserId?: string;
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
}

export function PostCard({ post, currentUserId }: PostCardProps) {
  const { user: activeUser } = useLocalApp();
  const { toast } = useToast();
  const [editorOpen, setEditorOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const owner = post.users;
  const quest = post.quests;
  const isOwner = currentUserId === post.user_id;
  const profileHref = isOwner
    ? "/profile"
    : `/profile?userId=${encodeURIComponent(owner?.id ?? post.user_id)}`;

  function handleEditSave(file: File) {
    if (!activeUser) return;
    startTransition(async () => {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        await updatePostImage(activeUser.id, post.id, dataUrl);
        toast("Post updated locally!", "success");
        setEditorOpen(false);
      } catch {
        toast("Failed to update post.", "error");
      }
    });
  }

  function handleVote(approve: boolean) {
    if (!activeUser) return;
    startTransition(async () => {
      await voteOnPost(activeUser.id, post.id, approve);
    });
  }

  return (
    <>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3">
          <Link href={profileHref}>
            <Avatar name={owner?.name ?? "User"} src={owner?.avatar} size="sm" />
          </Link>
          <div className="min-w-0 flex-1">
            <Link
              href={profileHref}
              className="text-sm font-semibold text-foreground hover:text-primary"
            >
              {owner?.name ?? "Unknown user"}
            </Link>
            {quest ? (
              <p className="truncate text-xs text-muted">
                {quest.title} · {quest.difficulty} · {quest.xp_reward} XP
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {post.edited_at ? (
              <span className="rounded-full border border-muted/40 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">
                Edited
              </span>
            ) : null}
            <time className="text-xs text-muted">{new Date(post.created_at).toLocaleDateString()}</time>
          </div>
        </div>

        <div className="relative aspect-[4/3] w-full bg-background">
          <Image
            src={post.image_url}
            alt="Quest completion"
            fill
            unoptimized
            className="object-cover"
          />
          {pending ? (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Spinner size="lg" label="Saving..." />
            </div>
          ) : null}
        </div>

        <div className="space-y-3 p-4">
          <p className="text-xs text-muted">
            {post.approvalsCount} of {post.friendsTotal} friends approved (
            {post.approvalPercent.toFixed(0)}%)
          </p>

          <p className="text-sm leading-relaxed text-foreground">
            <span className="mr-2 font-semibold">{owner?.name ?? "User"}</span>
            {post.caption}
          </p>

          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setEditorOpen(true)}
                disabled={pending}
              >
                <Pencil size={14} />
                Edit post
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => handleVote(true)}
                className={cn(
                  "flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition",
                  post.votedByUser === true
                    ? "bg-success/20 text-success"
                    : "border border-border text-muted hover:border-success hover:text-success",
                )}
              >
                <ThumbsUp size={16} />
                Approve
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => handleVote(false)}
                className={cn(
                  "flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition",
                  post.votedByUser === false
                    ? "bg-danger/20 text-danger"
                    : "border border-border text-muted hover:border-danger hover:text-danger",
                )}
              >
                <ThumbsDown size={16} />
                Disapprove
              </button>
            </div>
          )}
        </div>
      </Card>

      <ImageEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initialImageUrl={post.image_url}
        title="Edit post image"
        onSave={handleEditSave}
      />
    </>
  );
}
