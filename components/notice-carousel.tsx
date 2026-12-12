"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Megaphone } from "lucide-react";

export type NoticeSlide = {
  id: string;
  title: string;
  body: string;
  kind: string;
  requiresParticipation: boolean;
};

export function NoticeCarousel({ notices }: { notices: NoticeSlide[] }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (notices.length < 2) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % notices.length), 8000);
    return () => window.clearInterval(timer);
  }, [notices.length]);
  if (notices.length === 0) {
    return (
      <section className="kagum-notice flex items-center gap-4 rounded-[28px] p-5 text-white">
        <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-primary">
          <Megaphone size={20} aria-hidden />
        </span>
        <div className="relative z-10">
          <p className="font-bold">Nothing posted right now</p>
          <p className="text-sm text-white/80">Event notices and participation posts will rotate here.</p>
        </div>
      </section>
    );
  }
  const current = notices[index] ?? notices[0];
  const kindLabel =
    current.kind === "event_notice" ? "Event notice" : current.kind === "participation" ? "Needs participation" : "Announcement";
  return (
    <section className="kagum-notice rounded-[28px] p-5 text-white sm:px-6">
      <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex h-14 w-14 shrink-0 -rotate-6 items-center justify-center rounded-[20px] bg-white text-primary">
          <Megaphone size={24} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-white/80">{kindLabel}</p>
          <h2 className="text-xl font-extrabold tracking-tight">{current.title}</h2>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-white/90">{current.body}</p>
          {current.requiresParticipation ? (
            <p className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">All team participation requested.</p>
          ) : null}
        </div>
        <Link className="shrink-0 self-start rounded-full bg-white px-4 py-2 text-sm font-semibold text-primary sm:self-center" href="/notices">
          All notices
        </Link>
      </div>
      {notices.length > 1 ? (
        <div className="relative z-10 mt-4 flex gap-1.5">
          {notices.map((n, i) => (
            <button
              key={n.id}
              type="button"
              aria-label={`Show notice ${i + 1}`}
              aria-pressed={i === index}
              className={`h-1.5 flex-1 cursor-pointer rounded-full transition-colors ${i === index ? "bg-white" : "bg-white/30 hover:bg-white/60"}`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
