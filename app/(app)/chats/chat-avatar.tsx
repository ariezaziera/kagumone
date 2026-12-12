import { MessagesSquare, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = ["tone-teal", "tone-violet", "tone-blue", "tone-amber", "tone-pink"] as const;

function toneFor(kind: "team" | "group" | "direct" | "person", seed: string) {
  if (kind === "team") return "tone-red";
  let sum = 0;
  for (const char of seed) sum = (sum + char.charCodeAt(0)) % 997;
  return TONES[sum % TONES.length];
}

export function ChatAvatar({
  kind,
  name,
  seed,
  size = "md",
  className,
}: {
  kind: "team" | "group" | "direct" | "person";
  name: string;
  seed?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const box = size === "lg" ? "h-11 w-11 text-base" : size === "sm" ? "h-8 w-8 text-xs" : "h-11 w-11 text-sm";
  const icon = size === "sm" ? 14 : 18;
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-(--tone-soft) font-bold text-(--tone-ink)",
        toneFor(kind, seed ?? name),
        box,
        className,
      )}
    >
      {kind === "group" ? <Users size={icon} /> : kind === "team" ? <MessagesSquare size={icon} /> : name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
