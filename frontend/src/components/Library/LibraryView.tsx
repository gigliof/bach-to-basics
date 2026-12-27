/**
 * The song library: every piece imported on this device, as cards. Opening a
 * card brings the song back with its fingering edits, annotations and
 * practice settings (key, tempo, loop).
 *
 * It is one of the app's modes (the header's Library | Practice switcher), shown
 * full screen under the header; the practice views stay mounted underneath,
 * so going back to Practice is instant (Escape works too).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { keySignatureToLabel } from "@bach-to-basics/shared";
import { useAppStore } from "../../store/useAppStore";
import {
  LEVEL_NAMES,
  estimateLevel,
  formatDuration,
  importedSongs,
  loadSong,
  relativeDay,
  visibleSongs,
  type LibrarySort,
  type SongEntry,
} from "../../store/library";
import { renderSheetThumbnail } from "../../utils/sheetThumbnail";
import { bestForSong } from "../../utils/bestScores";
import { FILE_ACCEPT } from "../../utils/fileKinds";
import { ImportFileButton } from "../ImportFileButton/ImportFileButton";
import { EasierDialog } from "../Easier/EasierDialog";

const SORTS: [LibrarySort, string][] = [
  ["recent", "Recent"],
  ["title", "Title"],
  ["added", "Added"],
  ["level", "Level"],
];

const SOURCE_LABELS: Record<string, string> = {
  midi: "MIDI",
  musicxml: "MusicXML",
  pdf: "PDF",
  audio: "Audio",
  youtube: "YouTube",
};

export function LibraryView({
  onImport,
  onDemo,
}: {
  onImport: (file: File) => void;
  onDemo: () => void;
}) {
  const { library: entries, setAppMode, document: openDoc } = useAppStore();
  const library = useMemo(() => importedSongs(entries), [entries]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<LibrarySort>("recent");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // The song "Make it easier" is open for
  const [easierFor, setEasierFor] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // After a delete, focus goes to the search box, or (when that was the last
  // song) to the empty library's first action
  const focusAfterRemove = () =>
    requestAnimationFrame(() =>
      (searchRef.current ?? rootRef.current?.querySelector<HTMLElement>("button"))?.focus()
    );
  const songs = useMemo(
    () => visibleSongs(library, { query, favoritesOnly, sort }),
    [library, query, favoritesOnly, sort]
  );

  // Escape goes back to Practice
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement).tagName === "INPUT") return;
      // Escape closes an open dialog first, not the Library
      if (easierFor) return;
      setAppMode("practice");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAppMode, easierFor]);

  // Cards made before they had a level or a thumbnail (or whose sheet music
  // has only just been made, e.g. after a MIDI import): fill them in, one
  // song at a time, in the background
  const missing = library.filter((e) => e.level === undefined || e.thumbnail === undefined);
  const missingKey = missing.map((e) => e.id).join(",");
  useEffect(() => {
    if (!missingKey) return;
    let cancelled = false;
    void (async () => {
      for (const id of missingKey.split(",")) {
        const doc = await loadSong(id);
        if (cancelled) return;
        const entry = useAppStore.getState().library.find((e) => e.id === id);
        if (!doc || !entry) continue;
        const patch: Partial<Pick<SongEntry, "level" | "thumbnail">> = {};
        if (entry.level === undefined) patch.level = estimateLevel(doc);
        // No sheet music yet: try again another time
        if (entry.thumbnail === undefined && (doc.musicXml || doc.mxlBuffer)) {
          patch.thumbnail = await renderSheetThumbnail(doc);
          if (cancelled) return;
        }
        if (Object.keys(patch).length) await useAppStore.getState().updateSong(id, patch);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [missingKey]);

  return (
    <div
      ref={rootRef}
      data-testid="library"
      style={{
        position: "fixed",
        top: 44, // under the header
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        overflowY: "auto",
        background:
          "radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--color-accent) 6%, transparent) 0%, transparent 60%), var(--color-notes-bg)",
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "20px 20px 40px" }}>
        {/* No title: the header's mode switcher already says this is the Library */}
        <input
          ref={fileInputRef}
          type="file"
          accept={FILE_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) {
              setAppMode("practice");
              onImport(file);
            }
            e.target.value = "";
          }}
        />

        {library.length === 0 ? (
          <EmptyLibrary onImport={() => fileInputRef.current?.click()} onDemo={onDemo} />
        ) : (
          <>
            {/* Search, sort, favourites */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 8,
                marginBottom: 16,
              }}
            >
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or composer"
                aria-label="Search the library"
                style={{
                  flex: "1 1 220px",
                  maxWidth: 340,
                  // One height for the whole toolbar: that of the pill groups
                  height: 34,
                  padding: "0 12px",
                  fontSize: 13,
                  fontFamily: "inherit",
                  color: "var(--color-text)",
                  background: "var(--color-surface)",
                  border: "1px solid var(--color-border)",
                  borderRadius: 8,
                }}
              />
              <div
                role="group"
                aria-label="Sort by"
                style={{
                  display: "flex",
                  padding: 3,
                  background: "var(--color-surface-2)",
                  border: "1px solid var(--color-border)",
                  borderRadius: 999,
                }}
              >
                {SORTS.map(([value, label]) => (
                  <button
                    key={value}
                    onClick={() => setSort(value)}
                    aria-pressed={sort === value}
                    className="font-semibold touch-hit hit-seg"
                    style={{
                      padding: "4px 12px",
                      fontSize: 12,
                      borderRadius: 999,
                      border: "none",
                      background: sort === value ? "var(--color-accent)" : "transparent",
                      color: sort === value ? "var(--color-on-accent)" : "var(--color-text-muted)",
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setFavoritesOnly((f) => !f)}
                aria-pressed={favoritesOnly}
                className="font-semibold touch-hit"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 5,
                  height: 34,
                  padding: "0 12px",
                  fontSize: 12,
                  borderRadius: 999,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  border: `1px solid ${favoritesOnly ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
                  background: favoritesOnly
                    ? "var(--color-accent-subtle)"
                    : "var(--color-surface-2)",
                  color: favoritesOnly ? "var(--color-accent-text)" : "var(--color-text-muted)",
                }}
              >
                <StarIcon filled={favoritesOnly} />
                Favourites
              </button>
              {/* How many songs, and a way to add one */}
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: 12,
                  color: "var(--color-text-muted)",
                  whiteSpace: "nowrap",
                }}
              >
                {songs.length < library.length && `${songs.length} of `}
                {library.length} {library.length === 1 ? "song" : "songs"} ·{" "}
                <button
                  data-testid="library-import"
                  className="touch-hit hit-link"
                  onClick={() => fileInputRef.current?.click()}
                  style={linkStyle}
                >
                  Import a file
                </button>
              </span>
            </div>

            {songs.length === 0 ? (
              <div
                style={{
                  padding: "40px 0",
                  textAlign: "center",
                  fontSize: 13,
                  color: "var(--color-text-muted)",
                }}
              >
                {favoritesOnly && !query ? (
                  "No favourites yet. Star a song to add it here."
                ) : (
                  <>
                    No songs match your search.{" "}
                    <button
                      onClick={() => {
                        setQuery("");
                        setFavoritesOnly(false);
                        searchRef.current?.focus();
                      }}
                      style={{ ...linkStyle, fontSize: 13 }}
                    >
                      Clear search
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div
                role="list"
                aria-label="Songs"
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))",
                  gap: 12,
                }}
              >
                {songs.map((song) => (
                  <SongCard
                    key={song.id}
                    song={song}
                    isOpen={openDoc?.id === song.id}
                    onRemoved={focusAfterRemove}
                    onEasier={() => setEasierFor(song.id)}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {easierFor && <EasierDialog songId={easierFor} onClose={() => setEasierFor(null)} />}
    </div>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────

function SongCard({
  song,
  isOpen,
  onRemoved,
  onEasier,
}: {
  song: SongEntry;
  isOpen: boolean;
  onRemoved: () => void;
  /** Open "Make it easier" for this song */
  onEasier: () => void;
}) {
  const { openSong, updateSong, removeSong, setAppMode } = useAppStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [hover, setHover] = useState(false);
  const titleRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const best = useMemo(() => bestForSong(song.fingerprint), [song.fingerprint]);

  const open = () => {
    if (renaming || menuOpen) return;
    if (isOpen) setAppMode("practice");
    else void openSong(song.id);
  };
  const meta = [
    song.level ? `Level ${song.level}` : null,
    song.keySignature ? keySignatureToLabel(song.keySignature) : null,
    formatDuration(song.totalDuration),
    SOURCE_LABELS[song.sourceType] ?? null,
  ].filter(Boolean);
  // Closing the menu or the rename field puts focus back where it came from
  const closeMenu = () => {
    setMenuOpen(false);
    setConfirmDelete(false);
    moreRef.current?.focus();
  };
  const endRename = (title: string) => {
    void updateSong(song.id, { title });
    setRenaming(false);
    requestAnimationFrame(() => titleRef.current?.focus());
  };
  useEffect(() => {
    if (confirmDelete) cancelRef.current?.focus();
  }, [confirmDelete]);

  const when = song.playedAt
    ? `Played ${relativeDay(song.playedAt)}`
    : `Added ${relativeDay(song.addedAt)}`;

  return (
    // A list item: the whole card opens the song with a click or tap, and the
    // title is the real button for keyboards and screen readers (a button
    // can't hold the star and the menu)
    <div
      role="listitem"
      data-testid="song-card"
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menuOpen) {
          e.stopPropagation();
          closeMenu();
        }
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => {
        setHover(false);
        if (!confirmDelete) setMenuOpen(false);
      }}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: 4,
        minHeight: 118,
        padding: "12px 12px 10px 14px",
        background: "var(--color-surface)",
        border: `1px solid ${isOpen ? "var(--color-accent)" : hover ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
        borderRadius: 12,
        boxShadow: hover
          ? "0 4px 16px color-mix(in srgb, var(--color-accent) 12%, transparent)"
          : "none",
        cursor: "pointer",
        transition: "border-color 0.12s, box-shadow 0.12s",
        textAlign: "left",
      }}
    >
      {/* The first bars of the sheet music, or an empty staff */}
      <SheetThumb svg={song.thumbnail ?? null} />

      {/* Title + favourite */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        {renaming ? (
          <input
            autoFocus
            defaultValue={song.title}
            aria-label="Song title"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") endRename(e.currentTarget.value);
              else if (e.key === "Escape") endRename(song.title);
            }}
            onBlur={(e) => {
              if (renaming) endRename(e.currentTarget.value);
            }}
            style={{
              flex: 1,
              minWidth: 0,
              padding: "3px 6px",
              fontSize: 14,
              fontWeight: 600,
              fontFamily: "inherit",
              color: "var(--color-text)",
              background: "var(--color-surface-2)",
              border: "1px solid var(--color-accent)",
              borderRadius: 6,
              outline: "none",
            }}
          />
        ) : (
          <button
            ref={titleRef}
            aria-label={`Open ${song.title}`}
            onClick={(e) => {
              e.stopPropagation();
              open();
            }}
            style={{
              flex: 1,
              minWidth: 0,
              padding: 0,
              border: "none",
              background: "transparent",
              textAlign: "left",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 14,
              fontWeight: 600,
              lineHeight: 1.3,
              color: "var(--color-text)",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              wordBreak: "break-word",
            }}
          >
            {song.title}
          </button>
        )}
        <IconButton
          label={song.favorite ? "Remove from favourites" : "Add to favourites"}
          pressed={song.favorite}
          onClick={() => void updateSong(song.id, { favorite: !song.favorite })}
          color={song.favorite ? "#f59e0b" : undefined}
        >
          <StarIcon filled={song.favorite} />
        </IconButton>
      </div>

      {song.composer && (
        <span
          style={{
            fontSize: 12,
            color: "var(--color-text-muted)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {song.composer}
        </span>
      )}
      <span
        style={{ fontSize: 11, color: "var(--color-text-muted)" }}
        title={
          song.level
            ? `Level ${song.level}: ${LEVEL_NAMES[song.level - 1]}, estimated from the notes per second, chord size, range and key`
            : undefined
        }
      >
        {meta.join(" · ")}
      </span>

      {/* Bottom row: best score, when, menu */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: "auto" }}>
        {isOpen && <Pill tone="accent">Open</Pill>}
        {best && (
          <Pill tone="muted" title={`Best Test Mode score, at ${best.tempoPct}% tempo`}>
            Best {best.score}%
          </Pill>
        )}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: "var(--color-text-muted)", whiteSpace: "nowrap" }}>
          {when}
        </span>
        <IconButton
          ref={moreRef}
          label="More actions"
          pressed={menuOpen}
          onClick={() => {
            setMenuOpen((m) => !m);
            setConfirmDelete(false);
          }}
        >
          <DotsIcon />
        </IconButton>
      </div>

      {menuOpen && (
        <div
          // The delete confirmation replaces the menu in the same spot
          role={confirmDelete ? "alertdialog" : "menu"}
          aria-label={confirmDelete ? "Delete song" : "Song actions"}
          aria-describedby={confirmDelete ? `delete-${song.id}` : undefined}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            right: 8,
            bottom: 40,
            zIndex: 5,
            minWidth: 170,
            padding: 6,
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
            display: "flex",
            flexDirection: "column",
            gap: 2,
          }}
        >
          {confirmDelete ? (
            <>
              <span
                id={`delete-${song.id}`}
                style={{
                  padding: "6px 8px 4px",
                  fontSize: 12,
                  color: "var(--color-text)",
                  lineHeight: 1.4,
                }}
              >
                <strong style={{ fontWeight: 600 }}>Delete “{song.title}”?</strong> Its fingering
                and annotations go too. This can't be undone.
              </span>
              <div style={{ display: "flex", gap: 6, padding: "4px 4px 2px" }}>
                <MenuButton ref={cancelRef} onClick={closeMenu}>
                  Cancel
                </MenuButton>
                <MenuButton
                  danger
                  onClick={() => {
                    void removeSong(song.id);
                    onRemoved();
                  }}
                >
                  Delete song
                </MenuButton>
              </div>
            </>
          ) : (
            <>
              <MenuItem
                onClick={() => {
                  setMenuOpen(false);
                  setRenaming(true);
                }}
                autoFocus
              >
                Rename
              </MenuItem>
              <MenuItem
                onClick={() => {
                  setMenuOpen(false);
                  onEasier();
                }}
              >
                Make it easier…
              </MenuItem>
              <MenuItem danger onClick={() => setConfirmDelete(true)}>
                Delete…
              </MenuItem>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyLibrary({ onImport, onDemo }: { onImport: () => void; onDemo: () => void }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        padding: "60px 20px",
        textAlign: "center",
      }}
    >
      <span style={{ fontSize: 15, fontWeight: 700, color: "var(--color-text)" }}>
        No songs yet
      </span>
      <span style={{ fontSize: 13, color: "var(--color-text-muted)", maxWidth: 340 }}>
        Every piece you import is kept here, on this device, with your fingering, notes and practice
        settings.
      </span>
      {/* Same call to action as Practice's empty screen */}
      <span style={{ marginTop: 6 }}>
        <ImportFileButton onClick={onImport} />
      </span>
      <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
        or{" "}
        <button
          onClick={() => useAppStore.getState().setPasteOpen(true)}
          title="Paste music written as text: ABC notation or MusicXML"
          style={{ ...linkStyle, fontSize: 11 }}
        >
          paste ABC or MusicXML
        </button>
        , or{" "}
        <button onClick={onDemo} style={{ ...linkStyle, fontSize: 11 }}>
          try a demo piece
        </button>
      </span>
    </div>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────────

const linkStyle: React.CSSProperties = {
  padding: 0,
  border: "none",
  background: "none",
  color: "var(--color-accent-text)",
  fontSize: 12,
  fontWeight: 600,
  fontFamily: "inherit",
  cursor: "pointer",
  textDecoration: "underline",
  textUnderlineOffset: 2,
};

/** The card's picture: the first system of the sheet, scaled to the card */
function SheetThumb({ svg }: { svg: string | null }) {
  return (
    <div
      aria-hidden="true"
      className="sheet-thumb"
      style={{
        height: 64,
        marginBottom: 6,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        borderRadius: 6,
        // A song without sheet music shows five faint staff lines instead
        background: svg
          ? "transparent"
          : "repeating-linear-gradient(to bottom, transparent 0 6px, var(--color-border) 6px 7px) 0 16px / 100% 35px no-repeat",
      }}
      // Made by alphaTab from the song's own sheet music (sanitised on import)
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

export function Pill({
  tone,
  title,
  children,
}: {
  tone: "accent" | "muted";
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      style={{
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        whiteSpace: "nowrap",
        border: `1px solid ${tone === "accent" ? "var(--color-accent-subtle-border)" : "var(--color-border)"}`,
        background: tone === "accent" ? "var(--color-accent-subtle)" : "var(--color-surface-2)",
        color: tone === "accent" ? "var(--color-accent-text)" : "var(--color-text-muted)",
      }}
    >
      {children}
    </span>
  );
}

function IconButton({
  ref,
  label,
  pressed,
  onClick,
  color,
  children,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  label: string;
  pressed: boolean;
  onClick: () => void;
  color?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={ref}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className="touch-hit hit-card"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{
        flexShrink: 0,
        width: 26,
        height: 26,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "none",
        borderRadius: 6,
        background: "transparent",
        color: color ?? "var(--color-text-muted)",
        cursor: "pointer",
      }}
    >
      {children}
    </button>
  );
}

function MenuItem({
  onClick,
  danger,
  autoFocus,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  autoFocus?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      role="menuitem"
      autoFocus={autoFocus}
      onClick={onClick}
      style={{
        padding: "8px 10px",
        background: "transparent",
        border: "none",
        borderRadius: 5,
        textAlign: "left",
        fontSize: 13,
        fontWeight: 500,
        fontFamily: "inherit",
        cursor: "pointer",
        color: danger ? "var(--color-danger-text)" : "var(--color-text)",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-2)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      {children}
    </button>
  );
}

function MenuButton({
  ref,
  onClick,
  danger,
  children,
}: {
  ref?: React.Ref<HTMLButtonElement>;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      ref={ref}
      onClick={onClick}
      style={{
        flex: 1,
        padding: "6px 10px",
        fontSize: 12,
        fontWeight: 600,
        fontFamily: "inherit",
        cursor: "pointer",
        borderRadius: 6,
        border: danger ? "none" : "1px solid var(--color-border)",
        background: danger ? "var(--color-danger)" : "var(--color-surface-2)",
        color: danger ? "var(--color-on-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}

const StarIcon = ({ filled }: { filled: boolean }) => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill={filled ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
  </svg>
);

const DotsIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);
