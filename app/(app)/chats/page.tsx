import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Star, Users } from "lucide-react";
import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";
import { loadChatPage } from "@/lib/services/chats";
import { EmptyState, buttonClass } from "@/components/ui";
import { cn, DISPLAY_TZ } from "@/lib/utils";
import { ChatAvatar } from "./chat-avatar";
import { ChatComposer, ChatHeaderActions, ChatStartPanels, ChatThread, GroupMembers } from "./chat-widgets";

function chatTime(value: Date) {
  return new Intl.DateTimeFormat("en-MY", {
    timeZone: DISPLAY_TZ,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

export default async function ChatsPage({ searchParams }: { searchParams: Promise<{ c?: string; view?: string; panel?: string }> }) {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  const { c, view, panel } = await searchParams;
  const page = await loadChatPage(c ?? null);
  const selected = page.thread;
  const showStarred = view === "starred" && !selected;
  const missing = Boolean(c) && !selected;
  const showMembers = panel === "members" && selected?.kind === "group";

  return (
    <div className="kagum-chat flex min-h-0 flex-1 flex-col">
      <div className={cn("grid min-h-0 flex-1 gap-4", selected?.kind === "group" ? "lg:grid-cols-[300px_minmax(0,1fr)_250px]" : "lg:grid-cols-[320px_minmax(0,1fr)]")}>
        <aside className={cn("kagum-chat-panel flex min-h-0 flex-col overflow-hidden", selected ? "hidden lg:flex" : "flex")}>
          <div className="px-5 pb-1 pt-5"><h1 className="text-xl font-bold text-text">Chats</h1><p className="mt-0.5 text-xs text-muted">Stay connected with your team</p></div>
          <ChatStartPanels people={page.partners} />
          <section className="chat-conversations min-h-0 flex-1 overflow-y-auto p-3">
            <div className="sticky top-0 z-10 mb-1 flex items-center justify-between gap-2 bg-surface px-2 py-2">
              <h2 className="text-xs font-bold text-secondary">Conversations</h2>
              <Link className={buttonClass(showStarred ? "primary" : "secondary", "gap-1 px-3 py-1 text-xs")} href="/chats?view=starred">
                <Star size={12} aria-hidden /> Starred
              </Link>
            </div>
            <ul className="space-y-1">
              {page.items.map((item) => {
                const active = item.id === selected?.id;
                return (
                  <li key={item.id}>
                    <Link
                      href={`/chats?c=${item.id}`}
                      aria-current={active ? "page" : undefined}
                      className={cn("chat-list-item flex items-center gap-3 rounded-[20px] border border-transparent px-3 py-3 transition-colors hover:bg-canvas", active ? "chat-list-active bg-primary-light" : "")}
                    >
                      <ChatAvatar kind={item.kind} name={item.title} seed={item.id} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-text">{item.title}</span>
                          {item.unread > 0 ? <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-white">{item.unread > 99 ? "99+" : item.unread}</span> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-secondary">{item.preview}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-muted">{item.pinned ? "Pinned · " : ""}{item.meta}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </aside>
        <section className={cn("chat-main kagum-chat-panel min-h-0 flex-col overflow-hidden", selected || missing || showStarred ? (showMembers ? "hidden lg:flex" : "flex") : "hidden lg:flex")}>
          {selected ? (
            <>
              <header className="chat-header flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3.5 lg:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Link className={cn(buttonClass("ghost", "h-9 w-9 shrink-0 p-0"), "lg:hidden")} href="/chats" aria-label="All chats">
                    <ArrowLeft size={18} aria-hidden />
                  </Link>
                  <ChatAvatar kind={selected.kind} name={selected.title} seed={selected.id} size="lg" />
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-text">{selected.title}</h2>
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted">{selected.hint}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selected.kind === "group" ? (
                    <Link className={cn(buttonClass("secondary", "gap-1 px-3 py-1.5 text-xs"), "lg:hidden")} href={`/chats?c=${selected.id}&panel=members`}>
                      <Users size={13} aria-hidden /> Members
                    </Link>
                  ) : null}
                  <ChatHeaderActions conversationId={selected.id} pinned={selected.chatPinned} closeLabel={selected.closeLabel} />
                </div>
              </header>
              <ChatThread
                conversationId={selected.id}
                emptyBody={selected.kind === "team" ? "Say hello. The whole team can read this chat." : selected.kind === "group" ? "Say hello to the group." : "Say hello. Only the two of you can read this chat."}
                canSend={page.canSend}
                initialPinned={selected.pinnedMessage}
                initial={selected.messages.map((message) => ({
                  id: message.id,
                  body: message.body,
                  authorName: message.authorName,
                  mine: message.mine,
                  deleted: message.deleted,
                  canDelete: message.canDelete,
                  starred: message.starred,
                  pinned: message.pinned,
                  file: message.file,
                  timeLabel: chatTime(message.createdAt),
                }))}
              />
              <ChatComposer conversationId={selected.id} disabled={!page.canSend} />
            </>
          ) : showStarred ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-bold text-text">Starred messages</h2>
                <Link className={cn(buttonClass("ghost", "px-2.5 py-1.5 text-xs"), "lg:hidden")} href="/chats">
                  All chats
                </Link>
              </div>
              {page.starred.length === 0 ? (
                <EmptyState illustration="quiet" title="No starred messages" body="Star a message to keep it here. Stars are only yours." />
              ) : (
                <ul className="space-y-2">
                  {page.starred.map((message) => (
                    <li key={message.id}>
                      <Link className="block rounded-[20px] border border-border bg-surface px-4 py-3 transition-colors hover:bg-canvas" href={`/chats?c=${message.conversationId}`}>
                        <span className="text-xs font-semibold text-secondary">{message.conversationTitle} · {message.authorName}</span>
                        <span className="mt-1 block text-sm text-text">{message.body}</span>
                        <span className="mt-1 block text-[11px] text-muted">{chatTime(message.createdAt)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : missing ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex justify-end border-b border-border px-3 py-3 lg:hidden">
                <Link className={buttonClass("ghost", "px-2.5 py-1.5 text-xs")} href="/chats">
                  All chats
                </Link>
              </div>
              <EmptyState illustration="quiet" title="That conversation is not available" body="It may belong to someone else, or it may have been removed from your list." />
            </div>
          ) : (
            <div className="chat-empty flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-12 text-center"><Image src="/art/chats.png" alt="" width={1024} height={1024} sizes="240px" className="mb-6 h-56 w-56 rounded-[32px] border-4 border-white bg-[#f8f3f1] shadow-[var(--shadow-lift)]" /><h2 className="text-xl font-bold text-text">Let’s start a conversation</h2><p className="mt-3 max-w-[300px] text-sm leading-relaxed text-muted">Choose a chat on the left, or start a private chat with someone from your team.</p><div className="mt-8 flex items-center gap-2 text-xs text-muted"><Users size={14} aria-hidden /><span>Team · Private · Groups</span></div></div>
          )}
        </section>
        {selected?.kind === "group" ? (
          <div className={cn("min-h-0 flex-col", showMembers ? "flex" : "hidden lg:flex")}>
            <GroupMembers conversationId={selected.id} members={selected.members} people={selected.invitees} canManage={selected.canManage} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
