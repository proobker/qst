"use client";

import { useRef, useState, useTransition } from "react";
import { ImagePlus } from "lucide-react";
import { useLocalApp } from "@/components/local-app-provider";
import { ImageEditor } from "@/components/image-editor";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/components/ui/toast";
import { submitQuestProof } from "@/lib/local-db";

type QuestUploadFormProps = {
  userQuestId: string;
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
}

function makeFallbackProofSvg(caption: string): string {
  const safe = caption.slice(0, 48).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
    <rect width="800" height="500" fill="#0f172a"/>
    <circle cx="400" cy="210" r="70" fill="#6366f1" fill-opacity="0.25"/>
    <text x="400" y="220" text-anchor="middle" fill="#e2e8f0" font-family="system-ui, sans-serif" font-size="36" font-weight="700">QUEST PROOF</text>
    <text x="400" y="290" text-anchor="middle" fill="#94a3b8" font-family="system-ui, sans-serif" font-size="20">${safe}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function QuestUploadForm({ userQuestId }: QuestUploadFormProps) {
  const { user } = useLocalApp();
  const { toast } = useToast();
  const [caption, setCaption] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [editedFile, setEditedFile] = useState<File | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setEditedFile(null);
      setEditorOpen(true);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!caption.trim()) {
      toast("Please add a caption.", "error");
      return;
    }

    startTransition(async () => {
      try {
        const file = editedFile ?? selectedFile;
        const imageDataUrl = file ? await readFileAsDataUrl(file) : makeFallbackProofSvg(caption.trim());
        await submitQuestProof(user.id, userQuestId, {
          caption: caption.trim(),
          imageDataUrl,
        });
        toast("Proof saved locally! Party review in progress...", "success");
        setCaption("");
        setSelectedFile(null);
        setEditedFile(null);
      } catch {
        toast("Upload failed. Try again.", "error");
      }
    });
  }

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border border-border p-3">
        <label className="block text-xs font-semibold uppercase tracking-wide text-muted">Caption</label>
        <Textarea
          required
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Explain what you did to complete this quest."
          className="min-h-24"
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileSelect}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border px-3 py-4 text-sm text-muted transition hover:border-primary hover:text-primary"
        >
          <ImagePlus size={18} />
          {editedFile || selectedFile ? "Change & edit photo" : "Choose photo to edit (optional offline)"}
        </button>

        {(editedFile || selectedFile) && (
          <p className="text-xs text-success">
            {editedFile ? "Edited photo ready" : `Selected: ${selectedFile?.name}`}
          </p>
        )}

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? <Spinner size="sm" /> : null}
          {pending ? "Saving..." : "Submit completion"}
        </Button>
      </form>

      <ImageEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initialFile={selectedFile}
        title="Edit quest photo"
        onSave={(file) => {
          setEditedFile(file);
          setEditorOpen(false);
        }}
      />
    </>
  );
}
