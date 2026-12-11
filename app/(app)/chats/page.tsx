import Link from "next/link";
import { MessageCircle, MessagesSquare, Users } from "lucide-react";
import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/context";
import { loadChatPage } from "@/lib/services/chats";
import { Badge, EmptyState, buttonClass } from "@/components/ui";
import { cn, DISPLAY_TZ } from "@/lib/utils";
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

function initial(name: string) {
  return name.trim().charAt(0).toUpperCase() || "?";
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
    <div className="kagum-chat flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-border bg-surface">
      <div className={cn("grid min-h-0 flex-1 gap-0", selected?.kind === "group" ? "lg:grid-cols-[280px_minmax(0,1fr)_240px]" : "lg:grid-cols-[310px_minmax(0,1fr)]")}>
        <aside className={cn("flex min-h-0 flex-col border-r border-border", selected ? "hidden lg:flex" : "flex")}>
          <div className="flex items-center gap-3 px-5 pb-3 pt-5"><span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-primary-light text-primary"><MessagesSquare size={20} aria-hidden /></span><div><h1 className="text-lg font-bold text-text">Chats</h1><p className="mt-0.5 text-xs text-muted">Stay connected with your team</p></div></div>
          <ChatStartPanels people={page.partners} />
          <section className="chat-conversations min-h-0 flex-1 overflow-y-auto bg-surface p-2">
            <div className="sticky top-0 z-10 mb-1 flex items-center justify-between gap-2 bg-surface px-3 py-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Conversations</h2>
              <Link className={buttonClass(showStarred ? "primary" : "ghost", "px-2.5 py-1 text-xs")} href="/chats?view=starred">
                Starred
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
                      className={cn("chat-list-item flex items-center gap-3 rounded-[12px] border border-transparent px-3 py-2.5 transition-colors hover:bg-canvas", active ? "chat-list-active bg-primary-light" : "")}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-canvas text-sm font-bold text-charcoal">{item.kind === "group" ? <Users size={18} aria-hidden /> : item.kind === "team" ? <MessagesSquare size={18} aria-hidden /> : initial(item.title)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-text">{item.title}</span>
                          {item.unread > 0 ? <Badge tone="info">{item.unread > 99 ? "99+" : item.unread}</Badge> : null}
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
        <section className={cn("chat-main min-h-0 flex-col overflow-hidden bg-surface", selected || missing || showStarred ? (showMembers ? "hidden lg:flex" : "flex") : "hidden lg:flex")}>
          {selected ? (
            <>
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-4 py-4 lg:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-light text-sm font-bold text-primary">{initial(selected.title)}</span>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-text">{selected.title}</h2>
                    <p className="mt-1 line-clamp-2 text-xs text-muted">{selected.hint}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link className={cn(buttonClass("ghost", "px-2.5 py-1.5 text-xs"), "lg:hidden")} href="/chats">
                    All chats
                  </Link>
                  {selected.kind === "group" ? (
                    <Link className={cn(buttonClass("secondary", "px-2.5 py-1.5 text-xs"), "lg:hidden")} href={`/chats?c=${selected.id}&panel=members`}>
                      Members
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
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <div className="mb-3 flex items-center justify-between">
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
                      <Link className="block rounded-[12px] border border-border px-3 py-2 hover:bg-canvas" href={`/chats?c=${message.conversationId}`}>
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
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-canvas/50 px-6 py-12 text-center"><div className="mb-6 flex h-20 w-20 items-center justify-center rounded-[24px] border border-border bg-surface text-primary"><MessageCircle size={36} strokeWidth={1.5} aria-hidden /></div><h2 className="text-xl font-bold text-text">Let’s start a conversation</h2><p className="mt-3 max-w-[300px] text-sm leading-relaxed text-muted">Choose a chat on the left, or start a private chat with someone from your team.</p><div className="mt-8 flex items-center gap-2 text-xs text-muted"><Users size={14} aria-hidden /><span>Team · Private · Groups</span></div></div>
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
