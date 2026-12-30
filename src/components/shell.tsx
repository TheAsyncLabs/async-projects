"use client";

import clsx from "clsx";
import { AtSign, ChartNoAxesColumn, CircleUser, House, Lock, LogOut, Menu, Moon, Plus, Sun, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOutAction } from "@/app/actions";
import { Avatar, type Person } from "./bits";

type Props = {
  user: Person & { role: string };
  projects: { key: string; name: string; isPrivate: boolean }[];
  unread: number;
};

export function Wordmark() {
  return (
    <span className="text-lg font-bold tracking-tight">
      Async <span className="font-medium text-muted">Projects</span>
    </span>
  );
}

function toggleTheme() {
  const root = document.documentElement;
  const dark = root.classList.contains("dark") || (!root.classList.contains("light") && matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.remove("light", "dark");
  root.classList.add(dark ? "light" : "dark");
  document.cookie = `theme=${dark ? "light" : "dark"}; path=/; max-age=31536000; samesite=lax`;
}

function NavLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm md:h-8",
        active ? "bg-hover font-medium text-ink" : "text-muted hover:bg-hover hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}

function Nav({ user, projects, unread }: Props) {
  const path = usePathname();
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-3">
      <Link href="/" className="hidden px-2.5 pt-1.5 md:block">
        <Wordmark />
      </Link>
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        <NavLink href="/" active={path === "/"}>
          <House className="size-4" /> My work
        </NavLink>
        <NavLink href="/inbox" active={path === "/inbox"}>
          <AtSign className="size-4" /> Mentions
          {unread > 0 && (
            <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold text-accent-ink">{unread}</span>
          )}
        </NavLink>
        {user.role === "admin" && (
          <>
            <NavLink href="/status" active={path === "/status" || path.startsWith("/status/")}>
              <ChartNoAxesColumn className="size-4" /> Team status
            </NavLink>
            <NavLink href="/settings/members" active={path === "/settings/members"}>
              <Users className="size-4" /> Members
            </NavLink>
          </>
        )}
      </nav>
      <nav aria-label="Projects" className="flex flex-col gap-0.5">
        <div className="flex h-7 items-center justify-between pr-1 pl-2.5 text-xs font-medium text-muted">
          Projects
          {user.role === "admin" && (
            <Link href="/projects/new" aria-label="New project" className="rounded p-1 hover:bg-hover hover:text-ink">
              <Plus className="size-4" />
            </Link>
          )}
        </div>
        {projects.map((project) => (
          <NavLink
            key={project.key}
            href={`/p/${project.key}`}
            active={path.startsWith(`/p/${project.key}/`) || path === `/p/${project.key}` || path.startsWith(`/issues/${project.key}-`)}
          >
            <span className="w-12 shrink-0 truncate font-mono text-xs">{project.key}</span>
            <span className="truncate">{project.name}</span>
            {project.isPrivate && <Lock className="ml-auto size-3.5 shrink-0" aria-label="Private" role="img" />}
          </NavLink>
        ))}
        {!projects.length && <p className="px-2.5 text-sm text-muted">None yet</p>}
      </nav>
      <div className="mt-auto flex items-center gap-1 border-t pt-3">
        <Link
          href="/settings/profile"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-hover"
          aria-label="Your profile"
        >
          {user ? <Avatar person={user} /> : <CircleUser className="size-5" />}
          <span className="truncate">{user.name}</span>
        </Link>
        <button type="button" className="btn btn-ghost px-2" onClick={toggleTheme} aria-label="Switch between light and dark">
          <Sun className="size-4 [.dark_&]:hidden" />
          <Moon className="hidden size-4 [.dark_&]:block" />
        </button>
        <form action={signOutAction}>
          <button className="btn btn-ghost px-2" aria-label="Sign out" title="Sign out">
            <LogOut className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

export function Shell({ children, ...props }: Props & { children: React.ReactNode }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path; // Following a link changes the path, which closes the menu.
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#main" className="btn btn-primary fixed top-2 left-2 z-50 -translate-y-16 focus:translate-y-0">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-bg px-4 md:hidden">
        <Link href="/">
          <Wordmark />
        </Link>
        <button
          type="button"
          className="btn btn-ghost relative -mr-2 px-2"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpenOn(open ? null : path)}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
          {!open && props.unread > 0 && <span className="absolute top-1 right-1 size-2 rounded-full bg-accent" />}
        </button>
      </header>
      <aside
        className={clsx(
          "bg-surface md:sticky md:top-0 md:block md:h-dvh md:border-r",
          open ? "fixed inset-x-0 top-14 bottom-0 z-30" : "hidden",
        )}
      >
        <Nav {...props} />
      </aside>
      <main id="main" className="min-w-0">
        {children}
      </main>
    </div>
  );
}
