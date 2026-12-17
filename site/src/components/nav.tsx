"use client";

import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, Chevron, GitHubMark, LanguagesIcon, MenuIcon, MenuToggleIcon, MoonIcon, SunIcon } from "@/components/icons";
import { LANGUAGES, NAV, REPO, SPEC_MENU, SPEC_PATHS, isActive, isCurrent, translateUrl, type MenuItem } from "@/lib/site";

/*
 * The site header: brand, the Spec dropdown, the section links, the language
 * menu, the theme toggle, the GitHub link and the mobile drawer. Rendered on
 * the server like everything else; the handlers below only add behaviour to
 * the same markup.
 */
export function Nav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <header className="nav">
      <a className="brand" href="/" aria-label="semver.xyz home">
        <span className="brand-word" translate="no">
          <span className="brand-name">semver</span>
          <span className="brand-tld">.xyz</span>
        </span>
      </a>
      <nav className="nav-links">
        <SpecMenu pathname={pathname} />
        {NAV.map((n) => (
          <NavLink key={n.href} href={n.href} label={n.label} pathname={pathname} cta={n.cta} />
        ))}
        <LanguageMenu pathname={pathname} />
        <ThemeToggle />
        <a href={REPO} className="nav-cta nav-cta-icon" target="_blank" rel="noopener" aria-label="GitHub repository" title="GitHub repository">
          <GitHubMark />
        </a>
        <button
          className="nav-toggle"
          type="button"
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav"
          onClick={() => setMobileOpen(!mobileOpen)}
        >
          <MenuToggleIcon />
        </button>
      </nav>
      <MobileNav pathname={pathname} open={mobileOpen} setOpen={setMobileOpen} />
    </header>
  );
}

function NavLink({ href, label, pathname, cta }: { href: string; label: string; pathname: string; cta?: boolean }) {
  const active = isActive(pathname, href);
  const cls = [active && "active", cta && "nav-cta"].filter(Boolean).join(" ");
  return (
    <a href={href} className={cls || undefined} aria-current={active ? "page" : undefined}>
      {label}
    </a>
  );
}

/*
 * The Spec dropdown: opens on hover (with a short close delay so the pointer
 * can travel to the panel) for fine pointers, and on click / Enter / Space
 * everywhere. Escape or a click outside closes it.
 */
function SpecMenu({ pathname }: { pathname: string }) {
  const m = SPEC_MENU;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef(0);
  const active = SPEC_PATHS.some((p) => isActive(pathname, p));

  const hoverable = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const set = (next: boolean) => {
    clearTimeout(closeTimer.current);
    setOpen(next);
  };

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);

  const item = (i: MenuItem, cls: string) => {
    const current = isCurrent(pathname, i.href);
    return (
      <a key={i.href} className={`${cls}${current ? " current" : ""}`} href={i.href} aria-current={current ? "page" : undefined}>
        <span className="menu-icon">
          <MenuIcon name={i.icon} />
        </span>
        <span className="menu-text">
          <span className="menu-title">
            {i.title}
            {i === m.featured ? (
              <>
                {" "}
                <span className="nav-ver">{m.badge}</span>
              </>
            ) : null}
          </span>
          {i.desc ? <span className="menu-desc">{i.desc}</span> : null}
        </span>
      </a>
    );
  };

  return (
    <div
      className={`nav-menu${open ? " open" : ""}`}
      data-nav-menu=""
      ref={ref}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse" && hoverable()) set(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse" || !hoverable()) return;
        closeTimer.current = window.setTimeout(() => setOpen(false), 140);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          set(false);
          triggerRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node | null)) set(false);
      }}
    >
      <button
        ref={triggerRef}
        className={`nav-menu-trigger${active ? " active" : ""}`}
        type="button"
        aria-expanded={open}
        aria-controls="spec-menu"
        onClick={() => set(!open)}
      >
        {m.label}{" "}
        <span className="nav-ver" aria-label={`version ${m.badge}`}>
          {m.badge}
        </span>
        <Chevron />
      </button>
      <div className="nav-panel" id="spec-menu" hidden={!open}>
        {item(m.featured, "menu-item menu-featured")}
        <div className="menu-grid">{m.items.map((i) => item(i, "menu-item"))}</div>
        <a className="menu-footer" href={m.footer.href}>
          <MenuIcon name={m.footer.icon} />
          <span>{m.footer.title}</span>
          <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  );
}

/*
 * The language menu. The site is written in English; each entry is a plain
 * link that hands the page being read to Google Translate, so there is nothing
 * to generate and the links work without script. A click, Enter or Space opens
 * the panel; Escape, a click outside or focus moving on closes it. Hidden on
 * narrow screens, where the drawer carries the same choice as a select.
 */
function LanguageMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [open]);

  return (
    <div
      className={`lang-menu${open ? " open" : ""}`}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !ref.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        className="lang-toggle"
        type="button"
        aria-label="Read in another language"
        title="Read in another language"
        aria-expanded={open}
        aria-controls="lang-menu"
        onClick={() => setOpen(!open)}
      >
        <LanguagesIcon />
      </button>
      <div className="nav-panel lang-panel" id="lang-menu" hidden={!open}>
        <div className="lang-label">Read in another language</div>
        <div className="lang-grid">
          <span className="lang-item current" aria-current="true">
            <span className="lang-name">English</span>
            <CheckIcon />
          </span>
          {LANGUAGES.map((l) => (
            <a key={l.code} className="lang-item" href={translateUrl(pathname, l.code)} hrefLang={l.code} rel="nofollow">
              <span className="lang-name" lang={l.code} translate="no">
                {l.name}
              </span>
              <span className="lang-english">{l.english}</span>
            </a>
          ))}
        </div>
        <div className="lang-footer">
          <span>Machine translation · English is normative</span>
          <a href={translateUrl(pathname)} rel="nofollow" aria-label="More languages">
            More <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>
    </div>
  );
}

/*
 * The resolved theme is an explicit choice when there is one, otherwise the
 * OS preference, so the first click always flips to the opposite of what the
 * visitor is currently seeing. The icons swap in CSS from `data-theme`.
 */
function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label="Toggle color theme"
      title="Toggle color theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <SunIcon />
      <MoonIcon />
    </button>
  );
}

/*
 * The mobile nav drawer. The text links are hidden on narrow screens, so the
 * hamburger reveals them in a panel below the header, with the language menu
 * as a select at the end (the bar has no room for another button). Closes on
 * link click, Escape, or when the viewport grows back to the desktop
 * breakpoint.
 */
function MobileNav({ pathname, open, setOpen }: { pathname: string; open: boolean; setOpen: (open: boolean) => void }) {
  const m = SPEC_MENU;
  const all = [m.featured, ...m.items, m.footer];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 880) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [open, setOpen]);

  return (
    <div
      className="mobile-nav"
      id="mobile-nav"
      hidden={!open}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a")) setOpen(false);
      }}
    >
        <div className="mobile-group">
          <div className="mobile-group-label">
            {m.label} <span className="nav-ver">{m.badge}</span>
          </div>
          {all.map((i) => {
            const current = isCurrent(pathname, i.href);
            return (
              <a key={i.href} href={i.href} className={current ? "active" : undefined} aria-current={current ? "page" : undefined}>
                <span className="menu-icon">
                  <MenuIcon name={i.icon} />
                </span>
                {i.title}
              </a>
            );
          })}
        </div>
        {NAV.map((n) => (
          <NavLink key={n.href} href={n.href} label={n.label} pathname={pathname} />
        ))}
        <div className="mobile-lang">
          <label className="lang-label" htmlFor="mobile-lang">
            Read in another language
          </label>
          <div className="lang-select">
            <LanguagesIcon />
            <select
              id="mobile-lang"
              translate="no"
              value=""
              onChange={(e) => {
                if (e.target.value) window.location.assign(e.target.value);
              }}
            >
              <option value="">English</option>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={translateUrl(pathname, l.code)} lang={l.code}>
                  {l.name}
                </option>
              ))}
              <option value={translateUrl(pathname)}>More languages…</option>
            </select>
            <Chevron />
          </div>
          <p className="lang-note">Machine translation by Google. English is the normative text.</p>
        </div>
    </div>
  );
}
