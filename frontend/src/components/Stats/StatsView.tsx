/**
 * Stats: your practice time, kept on this device. Days in a row, today, the
 * last 7 days and all time; minutes per day for the last two weeks; a
 * calendar of the last weeks; the songs you practised most.
 *
 * A mode like Library: full screen under the header, Escape goes back to
 * Practice. What counts as practice is in store/practiceLog.ts.
 */
import { useEffect, useMemo } from "react";
import { useAppStore } from "../../store/useAppStore";
import {
  bestStreak,
  currentStreak,
  dayTotal,
  dayKey,
  formatPracticeTime,
  lastDays,
  loadPracticeLog,
  songTotals,
  totalSeconds,
} from "../../store/practiceLog";
import { EAR_KINDS } from "../../utils/earTraining";
import { NOTE_READING_ID, earTrainingId } from "../../utils/exerciseId";
import { relativeDay } from "../../store/library";
import { flushPracticeLog } from "../../hooks/usePracticeTracker";

const BAR_DAYS = 14;
const CALENDAR_WEEKS = 16;
const TOP_SONGS = 8;

export function StatsView() {
  const { library, setAppMode, openSong, document: openDoc } = useAppStore();

  // Escape goes back to Practice
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAppMode("practice");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAppMode]);

  const stats = useMemo(() => {
    flushPracticeLog(); // what was just counted is in, too
    const log = loadPracticeLog();
    const today = new Date();
    const week = lastDays(log, 7, today);
    return {
      today,
      streak: currentStreak(log, today),
      best: bestStreak(log),
      todaySeconds: dayTotal(log, dayKey(today)),
      weekSeconds: week.reduce((a, d) => a + d.seconds, 0),
      allSeconds: totalSeconds(log),
      bars: lastDays(log, BAR_DAYS, today),
      calendar: calendarDays(log, today),
      songs: songTotals(log),
    };
  }, []);

  const titles = new Map<string, { title: string; composer?: string | null }>(
    library.map((s) => [s.id, s])
  );
  titles.set(NOTE_READING_ID, { title: "Note reading" });
  for (const { value, label } of EAR_KINDS)
    titles.set(earTrainingId(value), { title: `${label} by ear` });
  /** Practised in Exercises, not as a piece that opens */
  const inExercises = new Set([
    NOTE_READING_ID,
    ...EAR_KINDS.map(({ value }) => earTrainingId(value)),
  ]);
  // Songs deleted since still count in the totals, but aren't listed
  const top = stats.songs.filter((s) => titles.has(s.songId)).slice(0, TOP_SONGS);

  return (
    <div
      data-testid="stats"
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
        {/* The same dashboard before any practice, at zero: what will fill in */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Headline numbers */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 12,
            }}
          >
            <Tile
              label="Days in a row"
              value={String(stats.streak)}
              note={
                stats.best === 0
                  ? "A minute a day keeps it going"
                  : stats.best > stats.streak
                    ? `Best: ${stats.best}`
                    : "Your best yet"
              }
              accent={stats.streak > 0}
            />
            <Tile label="Today" value={formatPracticeTime(stats.todaySeconds)} />
            <Tile label="Last 7 days" value={formatPracticeTime(stats.weekSeconds)} />
            <Tile label="All time" value={formatPracticeTime(stats.allSeconds)} />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
              gap: 12,
            }}
          >
            <Card title="Minutes per day" subtitle="Last 2 weeks">
              <DayBars days={stats.bars} />
            </Card>
            <Card title="Practice calendar" subtitle={`Last ${CALENDAR_WEEKS} weeks`}>
              <Calendar weeks={stats.calendar} today={stats.today} />
            </Card>
          </div>

          <Card title="Most practised">
            {top.length === 0 ? (
              <p style={{ fontSize: 12, color: "var(--color-text-muted)", padding: "4px 0 2px" }}>
                The songs you practise most will show up here.
              </p>
            ) : (
              <ol
                aria-label="Most practised songs"
                style={{ listStyle: "none", display: "flex", flexDirection: "column", gap: 2 }}
              >
                {top.map((s) => {
                  const song = titles.get(s.songId)!;
                  return (
                    <li key={s.songId}>
                      <button
                        onClick={() =>
                          inExercises.has(s.songId)
                            ? setAppMode("exercises")
                            : openDoc?.id === s.songId
                              ? setAppMode("practice")
                              : void openSong(s.songId)
                        }
                        title={`Open ${song.title}`}
                        className="stats-song"
                        style={{
                          width: "100%",
                          display: "grid",
                          gridTemplateColumns: "minmax(0, 1fr) auto",
                          alignItems: "center",
                          columnGap: 12,
                          rowGap: 5,
                          padding: "8px 10px",
                          border: "none",
                          borderRadius: 8,
                          background: "transparent",
                          textAlign: "left",
                          cursor: "pointer",
                          fontFamily: "inherit",
                        }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <span
                            style={{
                              display: "block",
                              fontSize: 13,
                              fontWeight: 600,
                              color: "var(--color-text)",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {song.title}
                          </span>
                          <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>
                            {song.composer ? `${song.composer} · ` : ""}
                            Last {relativeDay(`${s.lastDay}T12:00:00`, stats.today)}
                          </span>
                        </span>
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 600,
                            color: "var(--color-text)",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {formatPracticeTime(s.seconds)}
                        </span>
                        {/* Share of the most practised song */}
                        <span
                          aria-hidden="true"
                          style={{
                            gridColumn: "1 / -1",
                            height: 4,
                            borderRadius: 999,
                            background: "var(--color-surface-3)",
                            overflow: "hidden",
                          }}
                        >
                          <span
                            style={{
                              display: "block",
                              height: "100%",
                              width: `${Math.max(2, (s.seconds / top[0].seconds) * 100)}%`,
                              borderRadius: 999,
                              background: "var(--color-accent)",
                            }}
                          />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>

          <p style={{ fontSize: 11, color: "var(--color-text-muted)", textAlign: "center" }}>
            Time counts while a song plays, and while you play with it paused. It stays on this
            device.
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Pieces ────────────────────────────────────────────────────────────────────

function Tile({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string;
  note?: string;
  accent?: boolean;
}) {
  return (
    <div
      style={{
        padding: "14px 16px",
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 12,
      }}
    >
      <div className="text-label">{label}</div>
      <div
        style={{
          marginTop: 4,
          fontSize: 24,
          fontWeight: 700,
          lineHeight: 1.2,
          color: accent ? "var(--color-accent-text)" : "var(--color-text)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </div>
      {note && (
        <div style={{ marginTop: 2, fontSize: 11, color: "var(--color-text-muted)" }}>{note}</div>
      )}
    </div>
  );
}

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      style={{
        padding: "14px 16px 16px",
        background: "var(--color-surface)",
        border: "1px solid var(--color-border)",
        borderRadius: 12,
        minWidth: 0,
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--color-text)" }}>{title}</span>
        {subtitle && (
          <span style={{ fontSize: 11, color: "var(--color-text-muted)" }}>{subtitle}</span>
        )}
      </div>
      {children}
    </section>
  );
}

const dayLabel = (date: Date) =>
  date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

/** One bar per day, minutes; the tallest day labelled on a recessive top line */
function DayBars({ days }: { days: { day: string; date: Date; seconds: number }[] }) {
  const busiest = Math.max(...days.map((d) => d.seconds));
  const max = Math.max(busiest, 60);
  const H = 120;
  return (
    <div>
      <div style={{ position: "relative", height: H }}>
        {/* Top line, at the busiest day */}
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: 0,
            borderTop: "1px dashed var(--color-border)",
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: "absolute",
            right: 0,
            top: -15,
            fontSize: 10,
            color: "var(--color-text-muted)",
          }}
        >
          {busiest > 0 ? formatPracticeTime(max) : ""}
        </span>
        <div
          role="list"
          aria-label="Minutes per day, last 2 weeks"
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "flex-end",
            gap: 4,
            borderBottom: "1px solid var(--color-border)",
          }}
        >
          {days.map((d) => {
            const h = d.seconds > 0 ? Math.max(3, (d.seconds / max) * H) : 0;
            const label = `${dayLabel(d.date)}: ${d.seconds ? formatPracticeTime(d.seconds) : "no practice"}`;
            return (
              <div
                key={d.day}
                role="listitem"
                aria-label={label}
                title={label}
                className="stats-bar"
                style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end" }}
              >
                <div
                  style={{
                    width: "100%",
                    maxWidth: 22,
                    margin: "0 auto",
                    height: h,
                    borderRadius: "4px 4px 0 0",
                    background: "var(--color-accent)",
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div aria-hidden="true" style={{ display: "flex", gap: 4, marginTop: 5 }}>
        {days.map((d, i) => (
          <span
            key={d.day}
            style={{
              flex: 1,
              textAlign: "center",
              fontSize: 10,
              color: i === days.length - 1 ? "var(--color-text)" : "var(--color-text-muted)",
              fontWeight: i === days.length - 1 ? 600 : 400,
            }}
          >
            {i === days.length - 1
              ? "Today"
              : d.date.toLocaleDateString(undefined, { weekday: "narrow" })}
          </span>
        ))}
      </div>
    </div>
  );
}

type CalendarDay = { day: string; date: Date; seconds: number; future: boolean };

/** Weeks as columns (Monday on top), from CALENDAR_WEEKS ago to this week */
function calendarDays(log: ReturnType<typeof loadPracticeLog>, today: Date): CalendarDay[][] {
  const mondayOffset = (today.getDay() + 6) % 7; // days since Monday
  const days = lastDays(log, CALENDAR_WEEKS * 7 - (6 - mondayOffset), today);
  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7).map((d) => ({ ...d, future: false })));
  }
  // Fill this week's days still to come, so the last column is whole
  const last = weeks[weeks.length - 1];
  for (let n = 1; last.length < 7; n++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, 12);
    last.push({ day: dayKey(date), date, seconds: 0, future: true });
  }
  return weeks;
}

/** One hue, more of it for more practice: none, <15 min, <30, <60, an hour or more */
const LEVELS = [15 * 60, 30 * 60, 60 * 60];
const levelColor = (seconds: number) => {
  if (seconds <= 0) return "var(--color-surface-3)";
  const level = LEVELS.filter((l) => seconds >= l).length;
  return `color-mix(in srgb, var(--color-accent) ${[45, 62, 80, 100][level]}%, var(--color-surface))`;
};

function Calendar({ weeks, today }: { weeks: CalendarDay[][]; today: Date }) {
  const todayKey = dayKey(today);
  return (
    <div>
      <div
        role="list"
        aria-label="Practice per day, by week"
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${weeks.length}, 1fr)`,
          gap: 3,
        }}
      >
        {weeks.map((week) => (
          <div key={week[0].day} style={{ display: "grid", gap: 3 }}>
            {week.map((d) => {
              const label = `${dayLabel(d.date)}: ${d.seconds ? formatPracticeTime(d.seconds) : "no practice"}`;
              return (
                <div
                  key={d.day}
                  role={d.future ? undefined : "listitem"}
                  aria-label={d.future ? undefined : label}
                  title={d.future ? undefined : label}
                  style={{
                    aspectRatio: "1",
                    maxHeight: 16,
                    borderRadius: 3,
                    background: d.future ? "transparent" : levelColor(d.seconds),
                    outline: d.day === todayKey ? "1.5px solid var(--color-text-muted)" : "none",
                    outlineOffset: 1,
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
      {/* Legend: what the shades mean */}
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          gap: 4,
          marginTop: 8,
          fontSize: 10,
          color: "var(--color-text-muted)",
        }}
      >
        None
        {[0, 60, 15 * 60, 30 * 60, 60 * 60].map((s) => (
          <span
            key={s}
            style={{ width: 10, height: 10, borderRadius: 2, background: levelColor(s) }}
          />
        ))}
        1 h+
      </div>
    </div>
  );
}
