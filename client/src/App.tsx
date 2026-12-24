import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshStatusLine, SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import {
  GlassBackdrop,
  GlassSheetCanvas,
  HEAD_FONT,
  SegmentedControl,
} from "./liquidGlass";
import chatgptIcon from "./assets/icons/chatgpt.png";
import claudeIcon from "./assets/icons/claude.png";
import commaIcon from "./assets/icons/comma.png";
import geminiIcon from "./assets/icons/gemini.png";
import grokIcon from "./assets/icons/grok-bot.png";
import harkIcon from "./assets/icons/hark.png";
import instinctIcon from "./assets/icons/instinct.png";
import museIcon from "./assets/icons/muse.png";
import ollieIcon from "./assets/icons/ollie.png";
import openclawIcon from "./assets/icons/openclaw.png";
import pallyIcon from "./assets/icons/pally.png";
import pokeIcon from "./assets/icons/poke.png";
import reneIcon from "./assets/icons/rene.png";

type Rankings = ApiResponse<typeof api, "getRankings">;
type Board = Rankings["models"];
type Entry = Board["entries"][number];
type Tab = "models" | "agents" | "upcoming" | "compare";
type UpcomingEntry = Rankings["upcoming"]["entries"][number];

function rankColor(rank: number): string {
  if (rank === 1) return "var(--gold)";
  if (rank === 2) return "var(--silver)";
  if (rank === 3) return "var(--bronze)";
  return "var(--dim)";
}

function Delta({ entry }: { entry: Entry }) {
  if (entry.prevRank === null) {
    return (
      <span className="text-[11px] font-bold" style={{ color: "var(--coral)" }}>
        新上榜
      </span>
    );
  }
  const diff = entry.prevRank - entry.rank;
  if (diff === 0) return <span className="text-[11px] text-[var(--dim)]">—</span>;
  return (
    <span
      role="img"
      className="text-[11px] font-bold"
      style={{ color: diff > 0 ? "var(--teal)" : "var(--coral)" }}
      aria-label={diff > 0 ? `上升 ${diff} 名` : `下降 ${-diff} 名`}
    >
      {diff > 0 ? `▲${diff}` : `▼${-diff}`}
    </span>
  );
}

function EntryChips({ entry }: { entry: Entry }) {
  return (
    <>
      {entry.tag === "NEW" && (
        <span
          className="glass-chip shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-black tracking-wide"
          style={{ color: "var(--coral)", transform: "rotate(-3deg)" }}
        >
          NEW
        </span>
      )}
      {entry.kind && (
        <span
          className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]"
        >
          {entry.kind}
        </span>
      )}
      {entry.groupStatus && (
        <span
          className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-bold"
          style={{
            color: entry.groupStatus.startsWith("可进")
              ? "var(--teal)"
              : entry.groupStatus.includes("无法")
                ? "var(--coral)"
                : "var(--dim)",
          }}
        >
          {entry.groupStatus}
        </span>
      )}
    </>
  );
}

// Every entry wears its own brand icon: the official mark for that AI
// (Claude's starburst, OpenAI's knot, Gemini's spark, each agent's own
// logo), copied into client/src/assets/icons so the bytes are ours.
// Models share their family mark — that is the icon those models ship
// with. Entries a future refresh adds without a known mark fall back to
// a monogram tile in a hue hashed from the name, so nobody is icon-less.
// fullBleed marks are square app icons with their own background; the
// rest are transparent marks that sit padded on the same glass tile.
type IconDef = { src: string; fullBleed?: boolean };
const AGENT_ICONS: Record<string, IconDef> = {
  "meta muse": { src: museIcon },
  instinct: { src: instinctIcon, fullBleed: true },
  "hark pro": { src: harkIcon },
  pally: { src: pallyIcon, fullBleed: true },
  "grok bot": { src: grokIcon, fullBleed: true },
  openclaw: { src: openclawIcon },
  comma: { src: commaIcon, fullBleed: true },
  poke: { src: pokeIcon, fullBleed: true },
  rene: { src: reneIcon },
  ollie: { src: ollieIcon, fullBleed: true },
};

function iconFor(entry: { name: string }): IconDef | null {
  const name = entry.name.toLowerCase();
  const agent = AGENT_ICONS[name];
  if (agent) return agent;
  if (name.startsWith("claude")) return { src: claudeIcon };
  if (name.startsWith("gpt") || name.startsWith("chatgpt")) return { src: chatgptIcon };
  if (name.startsWith("gemini")) return { src: geminiIcon };
  if (name.startsWith("grok")) return { src: grokIcon, fullBleed: true };
  return null;
}

function EntryIcon({
  entry,
  size = 46,
  delayMs,
}: {
  entry: { name: string };
  size?: number;
  delayMs?: number;
}) {
  const def = iconFor(entry);
  const tileStyle: CSSProperties = {
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.3),
    ...(delayMs !== undefined
      ? ({ "--d": `${delayMs}ms` } as CSSProperties)
      : {}),
  };
  const animClass = delayMs !== undefined ? "icon-in " : "";
  if (!def) {
    let hash = 0;
    for (const ch of entry.name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
    const letter = (entry.name.match(/[A-Za-z0-9]/)?.[0] ?? entry.name[0] ?? "?").toUpperCase();
    return (
      <div
        aria-hidden="true"
        data-glass="1"
        className={`${animClass}flex shrink-0 items-center justify-center font-black`}
        style={{
          ...tileStyle,
          background: "var(--surface)",
          color: `hsl(${hash} 45% 40%)`,
          fontFamily: HEAD_FONT,
          fontSize: Math.round(size * 0.44),
        }}
      >
        {letter}
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      data-glass="1"
      className={`${animClass}shrink-0 overflow-hidden`}
      style={{
        ...tileStyle,
        background: def.fullBleed ? undefined : "var(--surface)",
      }}
    >
      <img
        src={def.src}
        alt=""
        width={size}
        height={size}
        draggable={false}
        className="block h-full w-full select-none"
        style={{
          objectFit: def.fullBleed ? "cover" : "contain",
          padding: def.fullBleed ? 0 : Math.round(size * 0.13),
          boxSizing: "border-box",
        }}
      />
    </div>
  );
}

const EntryRow = memo(function EntryRow({
  entry,
  index,
  maxScore,
  accent,
  onSelect,
}: {
  entry: Entry;
  index: number;
  maxScore: number;
  accent: string;
  onSelect: (entry: Entry) => void;
}) {
  const pct = maxScore > 0 ? Math.max(6, (entry.score / maxScore) * 100) : 0;
  const podium = entry.rank <= 3;
  const delayMs = index * 45;
  return (
    <li className="row-in" style={{ "--d": `${delayMs}ms` } as CSSProperties}>
      <button
        type="button"
        onClick={() => onSelect(entry)}
        aria-label={`第 ${entry.rank} 名 ${entry.name}，${entry.score.toFixed(1)} 分${entry.bestAt ? `，最擅长${entry.bestAt}` : ""}，查看详情`}
        className={`${podium ? "glass-strong" : "glass"} block w-full rounded-[22px] px-4 py-3.5 text-left`}
      >
        <div className="flex items-start gap-3">
          <div
            className="w-7 shrink-0 pt-1 text-center font-black tabular-nums"
            style={{
              fontFamily: HEAD_FONT,
              fontSize: podium ? 26 : 20,
              lineHeight: 1.1,
              color: rankColor(entry.rank),
            }}
            aria-hidden="true"
          >
            {entry.rank}
          </div>
          <EntryIcon entry={entry} size={podium ? 52 : 46} delayMs={delayMs} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className="font-bold text-[var(--text)]"
                style={{ fontFamily: HEAD_FONT, fontSize: podium ? 19 : 16 }}
              >
                {entry.name}
              </span>
              <EntryChips entry={entry} />
            </div>
            <div className="mt-0.5 text-xs text-[var(--dim)]">{entry.maker}</div>
            {entry.bestAt && (
              <span className="mt-1 block text-[13px] leading-snug">
                <span
                  className="glass-chip mr-1.5 rounded-full px-2 py-0.5 text-[11px] font-black"
                  style={{ color: accent }}
                >
                  最擅长
                </span>
                <span className="font-bold text-[var(--text)]">{entry.bestAt}</span>
              </span>
            )}
            {entry.note && (
              <span className="mt-1 block text-[13px] leading-snug text-[var(--text)] opacity-85">
                {entry.note}
              </span>
            )}
            {entry.groupNote && (
              <span className="mt-1 block text-xs leading-snug text-[var(--dim)]">{entry.groupNote}</span>
            )}
            <div
              data-glass="1"
              className="mt-2.5 h-1.5 overflow-hidden rounded-full"
              style={{ background: "var(--track)" }}
              aria-hidden="true"
            >
              <div
                className="bar-grow h-full rounded-full"
                style={
                  {
                    width: `${pct}%`,
                    background: accent,
                    opacity: 0.78,
                    "--d": `${delayMs}ms`,
                  } as CSSProperties
                }
              />
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div
              className="font-black tabular-nums text-[var(--text)]"
              style={{ fontSize: podium ? 22 : 18, lineHeight: 1.1 }}
            >
              {entry.score.toFixed(1)}
            </div>
            <Delta entry={entry} />
          </div>
          <div
            className="shrink-0 self-center text-xl font-bold text-[var(--dim)]"
            aria-hidden="true"
          >
            ›
          </div>
        </div>
      </button>
    </li>
  );
});

function gapText(a: number, b: number): string {
  return Math.abs(a - b).toFixed(1);
}

// The nine AA Intelligence Index component tests, grouped by the four
// categories (25% each). Weights/units/glosses are the published
// methodology; scores and ranks come from the entry's component data.
type ComponentDef = {
  key: string;
  label: string;
  gloss: string;
  weight: number;
  unit: "%" | "Elo" | "指数";
};
const COMPONENT_CATEGORIES: Array<{ name: string; defs: ComponentDef[] }> = [
  {
    name: "知识工作",
    defs: [
      { key: "briefcase", label: "AA-Briefcase v1.1", gloss: "智能体知识工作（多周业务项目）", weight: 15, unit: "Elo" },
      { key: "automation", label: "AutomationBench", gloss: "办公软件流程自动化", weight: 5, unit: "%" },
      { key: "gdppdf", label: "GDP.pdf", gloss: "长篇专业文档问答", weight: 5, unit: "%" },
    ],
  },
  {
    name: "编程",
    defs: [
      { key: "frontiercode", label: "FrontierCode 2.0", gloss: "在真实开源仓库里改代码", weight: 15, unit: "%" },
      { key: "terminalbench", label: "Terminal-Bench 4.1", gloss: "在终端里完成编程任务", weight: 10, unit: "%" },
    ],
  },
  {
    name: "科学",
    defs: [
      { key: "tbscience", label: "Terminal-Bench-Science 0.1", gloss: "在终端里做科研流程任务", weight: 15, unit: "%" },
      { key: "frontierphysics", label: "FrontierPhysics", gloss: "研究级物理题（v5.1 起替代 CritPt）", weight: 10, unit: "%" },
    ],
  },
  {
    name: "通识",
    defs: [
      { key: "omniscience", label: "AA-Omniscience v1.1", gloss: "事实问答（准确率与少幻觉）", weight: 15, unit: "指数" },
      { key: "hle", label: "HLE-Diamond", gloss: "专家级推理与知识问答", weight: 10, unit: "%" },
    ],
  },
];

function ModelComponents({ entry, accent }: { entry: Entry; accent: string }) {
  const byKey = new Map((entry.components ?? []).map((c) => [c.key, c]));
  return (
    <div className="mt-5">
      <h3
        className="text-[17px] font-black text-[var(--text)]"
        style={{ fontFamily: HEAD_FONT }}
      >
        各方面能力 · 9 项测试
      </h3>
      <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">
        综合指数由这 9 项测试合成，知识工作、编程、科学、通识各占
        25%。下面是{entry.config ? ` ${entry.config} 档位` : ""}
        的原始成绩和在全部模型配置中的名次；合成时会换算到同一尺度，所以不能直接平均。
      </p>
      {entry.components === null ? (
        <p className="glass mt-3 rounded-2xl p-4 text-sm text-[var(--dim)]">
          暂无分项测试数据，来源链接在下面。
        </p>
      ) : (
        COMPONENT_CATEGORIES.map((category) => (
          <div key={category.name} className="mt-4">
            <div className="flex items-center gap-2">
              <h4
                className="text-sm font-black text-[var(--text)]"
                style={{ fontFamily: HEAD_FONT }}
              >
                {category.name}
              </h4>
              <span className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-bold text-[var(--dim)]">
                占 25%
              </span>
            </div>
            <div className="mt-2 flex flex-col gap-2">
              {category.defs.map((def) => {
                const comp = byKey.get(def.key);
                const scoreText = comp
                  ? def.unit === "%"
                    ? `${comp.score.toFixed(1)}%`
                    : def.unit === "Elo"
                      ? `${Math.round(comp.score)} Elo`
                      : comp.score.toFixed(1)
                  : null;
                return (
                  <div key={def.key} className="glass rounded-2xl px-3.5 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-bold text-[var(--text)]">
                            {comp?.label ?? def.label}
                          </span>
                          <span className="text-[11px] font-bold text-[var(--dim)]">
                            权重 {def.weight}%
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--dim)]">{def.gloss}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        {comp && scoreText ? (
                          <>
                            <div className="text-[17px] font-black leading-tight tabular-nums text-[var(--text)]">
                              {scoreText}
                            </div>
                            <div className="text-[11px] text-[var(--dim)]">
                              全部配置第 {comp.rank} 名
                            </div>
                          </>
                        ) : (
                          <div className="text-sm text-[var(--dim)]">暂无数据</div>
                        )}
                      </div>
                    </div>
                    {comp && def.unit !== "Elo" && (
                      <div
                        data-glass="1"
                        className="mt-2 h-1.5 overflow-hidden rounded-full"
                        style={{ background: "var(--track)" }}
                        aria-hidden="true"
                      >
                        <div
                          className="bar-grow h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(2, comp.score))}%`,
                            background: accent,
                            opacity: 0.78,
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function EntryDetail({
  board,
  tab,
  entry,
  closing,
  onClose,
}: {
  board: Board;
  tab: "models" | "agents";
  entry: Entry;
  closing: boolean;
  onClose: () => void;
}) {
  const accent = tab === "agents" ? "var(--teal)" : "var(--accent)";
  const top = board.entries[0];
  const above = entry.rank > 1 ? board.entries[entry.rank - 2] : undefined;
  const below = board.entries[entry.rank];
  const pct = top && top.score > 0 ? Math.max(6, (entry.score / top.score) * 100) : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (opener?.isConnected) opener.focus();
    };
  }, [onClose]);

  const facts: Array<{ label: string; value: string }> = [];
  if (entry.prevRank === null) {
    facts.push({ label: "名次变化", value: "新上榜（上次不在前十）" });
  } else if (entry.prevRank !== entry.rank) {
    const diff = entry.prevRank - entry.rank;
    facts.push({
      label: "名次变化",
      value:
        diff > 0
          ? `比上次上升 ${diff} 名（上次第 ${entry.prevRank} 名）`
          : `比上次下降 ${-diff} 名（上次第 ${entry.prevRank} 名）`,
    });
  }
  // Rank 2's gap to #1 is already the "above" fact below; don't repeat it.
  if (top && entry.rank !== 2) {
    facts.push({
      label: "与第 1 名",
      value:
        entry.rank === 1
          ? "本榜最高分"
          : `差 ${gapText(top.score, entry.score)} 分（第 1 名 ${top.name}，${top.score.toFixed(1)} 分）`,
    });
  }
  if (above) {
    facts.push({
      label: `与第 ${above.rank} 名`,
      value:
        above.score === entry.score
          ? `与 ${above.name} 同分，按来源顺序排在其后`
          : `差 ${gapText(above.score, entry.score)} 分（${above.name}）`,
    });
  }
  if (below) {
    facts.push({
      label: `与第 ${below.rank} 名`,
      value:
        below.score === entry.score
          ? `与 ${below.name} 同分，按来源顺序排在其前`
          : `领先 ${gapText(entry.score, below.score)} 分（${below.name}）`,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${entry.name} 详情`}
    >
      <button
        type="button"
        aria-label="关闭详情"
        onClick={onClose}
        className={`${closing ? "fade-exit" : "fade-anim"} absolute inset-0`}
        style={{ background: "rgba(255,255,255,0.35)", backdropFilter: "blur(32px) saturate(150%)", WebkitBackdropFilter: "blur(32px) saturate(150%)" }}
      />
      <div
        data-glass-sheet="1"
        className={`${closing ? "sheet-exit" : "sheet-anim"} glass-strong glass-sheet relative w-full max-w-2xl rounded-t-[28px] sm:rounded-[28px]`}
      >
        <GlassSheetCanvas closing={closing} />
        <div
          data-sheet-scroll="1"
          className="pb-safe relative overflow-y-auto"
          style={{ maxHeight: "88vh", zIndex: 1 }}
        >
        <div className="px-5 pb-6 pt-3">
          <div
            className="mx-auto mb-3 h-1.5 w-10 rounded-full sm:hidden"
            style={{ background: "var(--track)" }}
            aria-hidden="true"
          />
          <div className="flex items-start gap-3.5">
            <EntryIcon entry={entry} size={58} />
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2
                  className="text-[22px] font-black leading-tight text-[var(--text)]"
                  style={{ fontFamily: HEAD_FONT }}
                >
                  {entry.name}
                </h2>
                <span
                  className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums"
                  style={{ color: rankColor(entry.rank) }}
                  aria-label={`第 ${entry.rank} 名`}
                >
                  第 {entry.rank} 名
                </span>
                <EntryChips entry={entry} />
              </div>
              <div className="mt-1 text-sm text-[var(--dim)]">
                {entry.maker} · {tab === "models" ? "所有 AI" : "Agent AI"}
                {entry.config ? ` · 最高分档位 ${entry.config}` : ""}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭详情"
              autoFocus
              className="glass flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold text-[var(--dim)]"
            >
              ✕
            </button>
          </div>

          <div className="glass mt-4 rounded-[20px] p-4">
            <div className="flex items-baseline gap-2">
              <span className="text-[34px] font-black leading-none tabular-nums text-[var(--text)]">
                {entry.score.toFixed(1)}
              </span>
              <span className="text-sm font-bold text-[var(--dim)]">
                {tab === "models" ? "智能指数" : "综合分 · 满分 10"}
              </span>
              <span className="ml-auto">
                <Delta entry={entry} />
              </span>
            </div>
            <div
              data-glass="1"
              className="mt-3 h-2 overflow-hidden rounded-full"
              style={{ background: "var(--track)" }}
              aria-hidden="true"
            >
              <div
                className="bar-grow h-full rounded-full"
                style={{
                  width: `${pct}%`,
                  background: accent,
                  opacity: 0.78,
                }}
              />
            </div>
            {top && entry.rank !== 1 && (
              <p className="mt-2 text-xs text-[var(--dim)]">
                条长按与第 1 名 {top.name}（{top.score.toFixed(1)} 分）的比例
              </p>
            )}
          </div>

          {entry.bestAt && (
            <div className="glass mt-4 rounded-[20px] p-4">
              <h3
                className="text-[17px] font-black text-[var(--text)]"
                style={{ fontFamily: HEAD_FONT }}
              >
                最擅长：{entry.bestAt}
              </h3>
              {entry.bestAtNote && (
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text)] opacity-90">
                  {entry.bestAtNote}
                </p>
              )}
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                这项强项可能不在本榜的排名指标里，只作标注，不影响名次。
                {entry.bestAtSourceUrl && (
                  <>
                    {" 依据："}
                    <a
                      href={entry.bestAtSourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold underline"
                      style={{ color: "var(--accent)" }}
                    >
                      {entry.bestAtSourceName ?? "来源"} ↗
                    </a>
                  </>
                )}
              </p>
            </div>
          )}
          {entry.weakness && (
            <div className="glass mt-4 rounded-[20px] p-4">
              <h3
                className="text-[17px] font-black text-[var(--text)]"
                style={{ fontFamily: HEAD_FONT }}
              >
                缺点：{entry.weakness}
              </h3>
              {entry.weaknessNote && (
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--text)] opacity-90">
                  {entry.weaknessNote}
                </p>
              )}
              {entry.weaknessSourceUrl && (
                <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                  依据：
                  <a
                    href={entry.weaknessSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    {entry.weaknessSourceName ?? "来源"} ↗
                  </a>
                </p>
              )}
            </div>
          )}
          {entry.note && (
            <p className="mt-4 text-[15px] leading-relaxed text-[var(--text)]">{entry.note}</p>
          )}
          {entry.groupNote && (
            <div className="mt-3">
              <h3 className="text-sm font-bold text-[var(--text)]">进群状态</h3>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{entry.groupNote}</p>
            </div>
          )}

          <dl className="mt-4 flex flex-col">
            {facts.map((fact) => (
              <div
                key={fact.label}
                className="flex items-baseline justify-between gap-4 py-2.5"
              >
                <dt className="shrink-0 text-sm font-bold text-[var(--dim)]">{fact.label}</dt>
                <dd className="text-right text-sm text-[var(--text)]">{fact.value}</dd>
              </div>
            ))}
          </dl>

          {tab === "models" && <ModelComponents entry={entry} accent={accent} />}

          <footer className="mt-4 text-[13px] leading-relaxed text-[var(--dim)]">
            <p>排名按来源公布的分数与顺序呈现，不做主观调整。</p>
            <p className="mt-1">
              数据日期：{board.asOf} · 来源：
              <a
                href={board.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline"
                style={{ color: "var(--accent)" }}
              >
                {board.sourceName} ↗
              </a>
              {tab === "models" && entry.detailUrl && (
                <>
                  {" · 分项数据："}
                  <a
                    href={entry.detailUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    BenchLeader 模型页 ↗
                  </a>
                </>
              )}
              {tab === "models" && (
                <>
                  {" · "}
                  <a
                    href="https://artificialanalysis.ai/methodology/intelligence-benchmarking"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    AA 指数方法说明 ↗
                  </a>
                </>
              )}
              {tab === "agents" && (
                <>
                  {" · 进群状态来源："}
                  <a
                    href="https://pachat.ai/"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    Pachat 官方名单 ↗
                  </a>
                </>
              )}
            </p>
          </footer>
        </div>
        </div>
      </div>
    </div>
  );
}

type GroupFilter = "all" | "joinable" | "notJoinable";

const GROUP_FILTER_OPTIONS: Array<{ key: GroupFilter; label: string }> = [
  { key: "all", label: "全部" },
  { key: "joinable", label: "可进群" },
  { key: "notJoinable", label: "无法 / 未确认" },
];

const COMPARE_BOARD_OPTIONS: Array<{
  key: "models" | "agents";
  label: string;
}> = [
  { key: "models", label: "所有 AI 里比" },
  { key: "agents", label: "Agent AI 里比" },
];

const TAB_ORDER: Tab[] = ["models", "agents", "upcoming", "compare"];
const MAIN_TAB_OPTIONS: Array<{ key: Tab; label: string }> = [
  { key: "models", label: "所有 AI" },
  { key: "agents", label: "Agent AI" },
  { key: "upcoming", label: "马上推出" },
  { key: "compare", label: "对比" },
];

function BoardView({
  board,
  tab,
  modelsBoard,
  direction,
}: {
  board: Board;
  tab: "models" | "agents";
  modelsBoard: Board;
  direction: "left" | "right";
}) {
  const accent = tab === "agents" ? "var(--teal)" : "var(--accent)";
  const maxScore = board.entries[0]?.score ?? 0;
  const [groupFilter, setGroupFilter] = useState<GroupFilter>("all");
  const [selected, setSelected] = useState<Entry | null>(null);
  const [closingDetail, setClosingDetail] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeDetail = () => {
    if (closingDetail) return;
    setClosingDetail(true);
    closeTimer.current = setTimeout(() => {
      setSelected(null);
      setClosingDetail(false);
    }, 230);
  };
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );
  const visibleEntries =
    tab !== "agents" || groupFilter === "all"
      ? board.entries
      : board.entries.filter((entry) =>
          groupFilter === "joinable"
            ? entry.groupStatus?.startsWith("可进")
            : !entry.groupStatus?.startsWith("可进"),
        );
  const instinct = board.entries.find((entry) => entry.name === "Instinct");
  const hark = board.entries.find((entry) => entry.name === "Hark Pro");
  const topClaude = modelsBoard.entries.find((entry) => entry.name.startsWith("Claude"));
  return (
    <section
      aria-label={tab === "models" ? "所有 AI 前十名" : "Agent AI 前十名"}
      className={direction === "right" ? "board-in-right" : "board-in-left"}
    >
      {board.highlight && (
        <article className="glass-strong row-in mb-4 rounded-[22px] p-4">
          <div className="flex items-center gap-2">
            <span
              className="glass-chip shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-black tracking-wide"
              style={{ color: "var(--coral)", transform: "rotate(-3deg)" }}
            >
              新消息
            </span>
            <h2 className="text-lg font-bold text-[var(--text)]" style={{ fontFamily: HEAD_FONT }}>
              {board.highlight.title}
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">{board.highlight.body}</p>
          <a
            href={board.highlight.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-block py-1 text-sm font-semibold underline"
            style={{ color: "var(--accent)" }}
          >
            {board.highlight.sourceName} ↗
          </a>
        </article>
      )}

      {tab === "agents" && (
        <div className="mb-4">
          <p className="glass row-in rounded-[22px] p-4 text-sm leading-relaxed text-[var(--text)]">
            排名完全按来源公布的分数与顺序，不做主观调整；进群标签不影响名次。
            {instinct &&
              `第 ${instinct.rank} 名 Instinct 是邀请制短信助理，Pachat 名单列有它，但没有账号暂时无法进群。`}
            {hark &&
              `第 ${hark.rank} 名 Hark Pro 是助理软件，不在 Pachat 名单中，无法进群。`}
          </p>
          <div className="glass row-in mt-3 rounded-[22px] px-4 py-2" style={{ "--d": "60ms" } as CSSProperties}>
            <button
              type="button"
              aria-expanded={whyOpen}
              onClick={() => setWhyOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-3 py-1.5 text-left text-sm font-bold text-[var(--text)]"
            >
              为什么 Codex、Claude 不在这个榜？
              <span
                aria-hidden="true"
                className="expandable-chevron shrink-0 text-[var(--dim)]"
                data-open={whyOpen}
              >
                ›
              </span>
            </button>
            <div className="expandable" data-open={whyOpen}>
              <div>
                <div className="flex flex-col gap-2 pb-2 pt-1 text-sm leading-relaxed text-[var(--text)] opacity-90">
                  <p>
                    这个榜排的是「个人
                    Agent」：替你处理订票、购物、邮件、日程等日常事务的产品。来源只收录「替你办事就是本体」的
                    Agent，聊天助手里的 Agent 模式不算。
                  </p>
                  <p>
                    Codex 是编程 Agent，专门写代码、改代码；Claude 本体是聊天助手，Claude Code
                    也是编程
                    Agent。它们不属于个人 Agent 这个类别，所以不在这个榜里——是类别不同，不是能力问题。
                  </p>
                  <p>
                    {topClaude
                      ? `Claude 的模型在「所有 AI」榜里按智能指数排名，目前最高的是 ${topClaude.name}，排第 ${topClaude.rank} 名。点上面的「所有 AI」就能看到。`
                      : "Claude 的模型在「所有 AI」榜里按智能指数排名，点上面的「所有 AI」就能看到。"}
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="row-in mt-3" style={{ "--d": "120ms" } as CSSProperties}>
            <SegmentedControl
              options={GROUP_FILTER_OPTIONS}
              value={groupFilter}
              onChange={setGroupFilter}
              ariaLabel="按进群状态筛选"
              fontSize={13}
              minHeight={36}
            />
          </div>
          {groupFilter !== "all" && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              筛选只隐藏条目，名次仍是原榜名次。
            </p>
          )}
        </div>
      )}

      <ol key={groupFilter} className="flex flex-col gap-2.5">
        {visibleEntries.map((entry, index) => (
          <EntryRow
            key={entry.name}
            entry={entry}
            index={index}
            maxScore={maxScore}
            accent={accent}
            onSelect={setSelected}
          />
        ))}
      </ol>
      {visibleEntries.length === 0 && (
        <p className="py-8 text-center text-sm text-[var(--dim)]">这个筛选下没有条目。</p>
      )}

      <footer className="glass mt-5 rounded-[22px] p-4 text-[13px] leading-relaxed text-[var(--dim)]">
        <p>{board.methodology}</p>
        <p className="mt-1">
          排序规则：完全按来源公布分数从高到低呈现，同分按来源顺序；不因社团成员、个人喜好或进群状态调整名次。
        </p>
        <p className="mt-1">
          「最擅长」按官方定位或来源的 Good at 标注，可能不在本榜指标里（比如 GPT-6.3 Astra
          靠视觉推理加编程做视频动画与场景，就不在智能指数里），只作说明，不影响名次；点进条目有依据链接。
        </p>
        <p className="mt-1">
          数据日期：{board.asOf} · 来源：
          <a
            href={board.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
            style={{ color: "var(--accent)" }}
          >
            {board.sourceName} ↗
          </a>
          {tab === "agents" && (
            <>
              {" · 进群状态来源："}
              <a
                href="https://pachat.ai/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold underline"
                style={{ color: "var(--accent)" }}
              >
                Pachat 官方名单 ↗
              </a>
            </>
          )}
        </p>
      </footer>

      {selected && (
        <EntryDetail
          board={board}
          tab={tab}
          entry={selected}
          closing={closingDetail}
          onClose={closeDetail}
        />
      )}
    </section>
  );
}


const UpcomingCard = memo(function UpcomingCard({ entry, index }: { entry: UpcomingEntry; index: number }) {
  const announced = entry.status === "announced";
  const delayMs = index * 45;
  return (
    <li className="row-in" style={{ "--d": `${delayMs}ms` } as CSSProperties}>
      <article className={`${index === 0 ? "glass-strong" : "glass"} rounded-[22px] px-4 py-3.5`}>
        <div className="flex items-start gap-3">
          <EntryIcon entry={entry} size={46} delayMs={delayMs} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3
                className="text-[17px] font-bold text-[var(--text)]"
                style={{ fontFamily: HEAD_FONT }}
              >
                {entry.name}
              </h3>
              <span
                className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-black"
                style={{ color: announced ? "var(--teal)" : "var(--coral)" }}
              >
                {announced ? "已官宣" : "传闻 · 未确认"}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-[var(--dim)]">
              {entry.maker} · 预计 {entry.window}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">
              <span
                className="glass-chip mr-1.5 rounded-full px-2 py-0.5 text-[11px] font-black"
                style={{ color: "var(--accent)" }}
              >
                潜力
              </span>
              {entry.potential}
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--dim)]">
              要留意：{entry.watch}
            </p>
            {entry.forecast && (
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--dim)]">
                估计实力：{entry.forecast}（第三方估计，不是官方跑分）
              </p>
            )}
            <a
              href={entry.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block py-1 text-[13px] font-semibold underline"
              style={{ color: "var(--accent)" }}
            >
              {entry.sourceName} ↗
            </a>
          </div>
        </div>
      </article>
    </li>
  );
});

// 独立一页：马上推出的 AI 大模型，挑有潜力的。不是排名——按预计时间排，
// 已官宣和传闻分开标，估计分注明是第三方估计。
function UpcomingView({
  asOf,
  entries,
  direction,
}: {
  asOf: string;
  entries: UpcomingEntry[];
  direction: "left" | "right";
}) {
  return (
    <section
      aria-label="马上推出的 AI 大模型"
      className={direction === "right" ? "board-in-right" : "board-in-left"}
    >
      <div className="glass-strong row-in mb-4 rounded-[22px] p-4">
        <h2 className="text-lg font-bold text-[var(--text)]" style={{ fontFamily: HEAD_FONT }}>
          马上推出 · 有潜力的
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text)]">
          这页不是排名，是观察名单：从已官宣和有报道的未发布模型里，挑时间近、证据较强、可能改变榜单或打开新形态的，按预计时间排。
          <span className="font-bold" style={{ color: "var(--teal)" }}>已官宣</span>
          是厂商自己公布的；
          <span className="font-bold" style={{ color: "var(--coral)" }}>传闻 · 未确认</span>
          是厂商还没认的，日期和估计分都可能落空。
        </p>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text)] opacity-90">
          先说一个已经出了但用不了的：OpenAI 12 月 21 日的 GPT-Ada 只给受邀企业（芯片设计仿真吞吐是参考核的
          5.0 倍，GPT-6.3 Astra 是 2.1 倍），没有公开价格和榜单分数，所以没进「所有
          AI」榜——等它公开上榜，榜单会自动更新到它。
        </p>
      </div>
      <ol className="flex flex-col gap-2.5">
        {entries.map((entry, index) => (
          <UpcomingCard key={entry.name} entry={entry} index={index} />
        ))}
      </ol>
      <footer className="glass mt-5 rounded-[22px] p-4 text-[13px] leading-relaxed text-[var(--dim)]">
        <p>
          挑选标准：预计在未来约两个月内、证据强度（官宣 &gt; 多方报道 &gt;
          代码/路由线索）、以及登顶或新形态的可能性。估计分是 ModelTape 的 Epoch
          Capabilities Index 预测，不是厂商数据。
        </p>
        <p className="mt-1">
          核对日期：{asOf} · 主要来源：
          <a
            href="https://modeltape.com/upcoming"
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
            style={{ color: "var(--accent)" }}
          >
            ModelTape 即将发布清单 ↗
          </a>
        </p>
      </footer>
    </section>
  );
}


// ---- 对比页 ----
// Pick any two entries from the SAME board and compare: total score gap
// (points + percent), pros （最擅长）, cons （缺点）, and per-test /
// per-category differences with how much higher each side is.
function ComparePicker({
  label,
  entries,
  value,
  onChange,
  accent,
}: {
  label: string;
  entries: Entry[];
  value: string;
  onChange: (name: string) => void;
  accent: string;
}) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1.5 block text-xs font-black" style={{ color: accent }}>
        {label}
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="glass w-full rounded-2xl px-3 py-2.5 text-[15px] font-bold text-[var(--text)]"
        style={{ minHeight: 46 }}
      >
        {entries.map((entry) => (
          <option key={entry.name} value={entry.name}>
            第{entry.rank}名 {entry.name}（{entry.score.toFixed(1)}）
          </option>
        ))}
      </select>
    </label>
  );
}

const CompareSide = memo(function CompareSide({
  entry,
  accent,
  scoreLabel,
}: {
  entry: Entry;
  accent: string;
  scoreLabel: string;
}) {
  return (
    <article className="glass min-w-0 flex-1 rounded-[22px] p-3.5">
      <div className="flex items-center gap-2.5">
        <EntryIcon entry={entry} size={42} />
        <div className="min-w-0">
          <h3
            className="text-[14px] font-black leading-tight text-[var(--text)]"
            style={{ fontFamily: HEAD_FONT }}
          >
            {entry.name}
          </h3>
          <div className="text-[11px] text-[var(--dim)]">
            第 {entry.rank} 名 · {entry.maker}
          </div>
        </div>
      </div>
      <div className="mt-2.5 flex items-baseline gap-1.5">
        <span className="text-[26px] font-black leading-none tabular-nums" style={{ color: accent }}>
          {entry.score.toFixed(1)}
        </span>
        <span className="text-[11px] font-bold text-[var(--dim)]">{scoreLabel}</span>
      </div>
      {entry.bestAt && (
        <div className="mt-3">
          <span
            className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-black"
            style={{ color: "var(--teal)" }}
          >
            优点
          </span>
          <p className="mt-1.5 text-[13px] font-bold leading-snug text-[var(--text)]">
            {entry.bestAt}
          </p>
          {entry.bestAtNote && (
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text)] opacity-85">
              {entry.bestAtNote}
            </p>
          )}
        </div>
      )}
      {entry.weakness && (
        <div className="mt-3">
          <span
            className="glass-chip rounded-full px-2 py-0.5 text-[11px] font-black"
            style={{ color: "var(--coral)" }}
          >
            缺点
          </span>
          <p className="mt-1.5 text-[13px] font-bold leading-snug text-[var(--text)]">
            {entry.weakness}
          </p>
          {entry.weaknessNote && (
            <p className="mt-1 text-[12px] leading-relaxed text-[var(--text)] opacity-85">
              {entry.weaknessNote}
            </p>
          )}
        </div>
      )}
      {(entry.kind || entry.groupStatus) && (
        <p className="mt-3 text-[12px] leading-relaxed text-[var(--dim)]">
          {[entry.kind, entry.groupStatus].filter(Boolean).join(" · ")}
        </p>
      )}
    </article>
  );
});

type CompareRow = {
  key: string;
  label: string;
  gloss: string;
  a: number | null;
  b: number | null;
  unit: string;
};

const CompareRows = memo(function CompareRows({
  title,
  rows,
  aName,
  bName,
  accentA,
  accentB,
}: {
  title: string;
  rows: CompareRow[];
  aName: string;
  bName: string;
  accentA: string;
  accentB: string;
}) {
  const winsA = rows.filter((r) => r.a !== null && r.b !== null && r.a > r.b).length;
  const winsB = rows.filter((r) => r.a !== null && r.b !== null && r.b > r.a).length;
  const ties = rows.filter((r) => r.a !== null && r.b !== null && r.a === r.b).length;
  return (
    <div className="glass mt-4 rounded-[22px] p-4">
      <h3 className="text-[16px] font-black text-[var(--text)]" style={{ fontFamily: HEAD_FONT }}>
        {title}
      </h3>
      <p className="mt-1 text-[13px] text-[var(--dim)]">
        <span className="font-bold" style={{ color: accentA }}>{aName}</span> 赢 {winsA} 项 ·{" "}
        <span className="font-bold" style={{ color: accentB }}>{bName}</span> 赢 {winsB} 项
        {ties > 0 ? ` · 平 ${ties} 项` : ""}
      </p>
      <div className="mt-2 flex flex-col">
        {rows.map((row) => {
          const diff = row.a !== null && row.b !== null ? row.a - row.b : null;
          const max = Math.max(row.a ?? 0, row.b ?? 0, 1);
          return (
            <div key={row.key} className="py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-sm font-bold text-[var(--text)]">{row.label}</span>
                  <span className="ml-1.5 text-[11px] text-[var(--dim)]">{row.gloss}</span>
                </div>
                {diff !== null && diff !== 0 ? (
                  <span
                    className="glass-chip shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums"
                    style={{ color: diff > 0 ? accentA : accentB }}
                  >
                    {diff > 0 ? aName : bName} 高 {Math.abs(diff).toFixed(1)}
                    {row.unit}
                  </span>
                ) : (
                  <span className="shrink-0 text-[11px] font-bold text-[var(--dim)]">
                    {diff === 0 ? "一样高" : "暂无数据"}
                  </span>
                )}
              </div>
              {[
                { value: row.a, color: accentA, name: aName },
                { value: row.b, color: accentB, name: bName },
              ].map((side) => (
                <div key={side.name} className="mt-1.5 flex items-center gap-2">
                  <span className="w-24 shrink-0 truncate text-[11px] text-[var(--dim)]">
                    {side.name}
                  </span>
                  <div
                    data-glass="1"
                    className="h-2 min-w-0 flex-1 overflow-hidden rounded-full"
                    style={{ background: "var(--track)" }}
                    aria-hidden="true"
                  >
                    <div
                      className="bar-grow h-full rounded-full"
                      style={{
                        width: `${side.value !== null ? Math.max(2, (side.value / max) * 100) : 0}%`,
                        background: side.color,
                        opacity: 0.78,
                      }}
                    />
                  </div>
                  <span className="w-16 shrink-0 text-right text-[12px] font-bold tabular-nums text-[var(--text)]">
                    {side.value !== null
                      ? `${side.value.toFixed(row.unit === " Elo" ? 0 : 1)}${row.unit}`
                      : "—"}
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
});

function CompareView({
  models,
  agents,
  direction,
}: {
  models: Board;
  agents: Board;
  direction: "left" | "right";
}) {
  const [boardKey, setBoardKey] = useState<"models" | "agents">("models");
  const board = boardKey === "models" ? models : agents;
  const [nameA, setNameA] = useState(models.entries[0]?.name ?? "");
  const [nameB, setNameB] = useState(models.entries[1]?.name ?? "");
  const switchBoard = (next: "models" | "agents") => {
    if (next === boardKey) return;
    const nextBoard = next === "models" ? models : agents;
    setBoardKey(next);
    setNameA(nextBoard.entries[0]?.name ?? "");
    setNameB(nextBoard.entries[1]?.name ?? "");
  };
  const a = board.entries.find((e) => e.name === nameA) ?? board.entries[0];
  const b = board.entries.find((e) => e.name === nameB) ?? board.entries[1];
  const accentA = "var(--accent)";
  const accentB = "var(--coral)";
  const rows = useMemo<CompareRow[]>(() => {
    if (!a || !b) return [];
    if (boardKey === "models") {
      const aByKey = new Map((a.components ?? []).map((c) => [c.key, c.score]));
      const bByKey = new Map((b.components ?? []).map((c) => [c.key, c.score]));
      return COMPONENT_CATEGORIES.flatMap((cat) =>
        cat.defs.map((def) => ({
          key: def.key,
          label: def.label,
          gloss: `${cat.name} · ${def.gloss}`,
          a: aByKey.get(def.key) ?? null,
          b: bByKey.get(def.key) ?? null,
          unit: def.unit === "%" ? "%" : def.unit === "Elo" ? " Elo" : "",
        })),
      );
    }
    const bByKey = new Map((b.subScores ?? []).map((x) => [x.key, x.score]));
    return (a.subScores ?? []).map((sub) => ({
      key: sub.key,
      label: sub.label,
      gloss: "来源分项分 · 满分 10",
      a: sub.score,
      b: bByKey.get(sub.key) ?? null,
      unit: "",
    }));
  }, [boardKey, a, b]);

  if (!a || !b) return null;
  const diff = a.score - b.score;
  const higher = diff > 0 ? a : diff < 0 ? b : null;
  const lower = diff > 0 ? b : a;
  const pct = lower.score > 0 ? (Math.abs(diff) / lower.score) * 100 : 0;

  return (
    <section
      aria-label="对比同一榜单的两个模型"
      className={direction === "right" ? "board-in-right" : "board-in-left"}
    >
      <div className="mb-4">
        <SegmentedControl
          options={COMPARE_BOARD_OPTIONS}
          value={boardKey}
          onChange={switchBoard}
          ariaLabel="选择要对比的榜单"
          fontSize={14}
          minHeight={38}
        />
      </div>
      <div className="flex items-end gap-2.5">
        <ComparePicker label="选第一个" entries={board.entries} value={a.name} onChange={setNameA} accent={accentA} />
        <button
          type="button"
          aria-label="交换两个"
          onClick={() => {
            setNameA(b.name);
            setNameB(a.name);
          }}
          className="glass seg-label mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-black text-[var(--dim)]"
        >
          ⇄
        </button>
        <ComparePicker label="选第二个" entries={board.entries} value={b.name} onChange={setNameB} accent={accentB} />
      </div>

      <div className="glass-strong row-in mt-4 rounded-[22px] p-4 text-center">
        {a.name === b.name ? (
          <p className="text-[15px] font-bold text-[var(--text)]">
            选了同一个，换一个就能对比啦
          </p>
        ) : higher ? (
          <>
            <p className="text-[17px] font-black leading-snug text-[var(--text)]" style={{ fontFamily: HEAD_FONT }}>
              {higher.name} 比 {lower.name} 高 {Math.abs(diff).toFixed(1)} 分
            </p>
            <p className="mt-1 text-[13px] text-[var(--dim)]">
              {higher.score.toFixed(1)} vs {lower.score.toFixed(1)} · 高约 {pct.toFixed(1)}% · 名次差{" "}
              {Math.abs(a.rank - b.rank)} 名（第 {higher.rank} 名 vs 第 {lower.rank} 名）
            </p>
          </>
        ) : (
          <p className="text-[17px] font-black text-[var(--text)]" style={{ fontFamily: HEAD_FONT }}>
            同分：都是 {a.score.toFixed(1)} 分
            <span className="mt-1 block text-[13px] font-bold text-[var(--dim)]">
              按来源顺序 {a.rank < b.rank ? a.name : b.name} 排在前面
            </span>
          </p>
        )}
      </div>

      <div className="mt-4 flex items-start gap-2.5">
        <CompareSide entry={a} accent={accentA} scoreLabel={boardKey === "models" ? "智能指数" : "综合分 / 10"} />
        <CompareSide entry={b} accent={accentB} scoreLabel={boardKey === "models" ? "智能指数" : "综合分 / 10"} />
      </div>

      {a.name !== b.name && rows.length > 0 && (
        <CompareRows
          title={boardKey === "models" ? "9 项测试逐项比" : "6 个分项逐项比"}
          rows={rows}
          aName={a.name}
          bName={b.name}
          accentA={accentA}
          accentB={accentB}
        />
      )}

      <footer className="glass mt-5 rounded-[22px] p-4 text-[13px] leading-relaxed text-[var(--dim)]">
        <p>
          只能在同一个榜里比：两个榜的分数不是一个尺度。优点按官方定位 / 来源 Good at，缺点
          {boardKey === "models"
            ? "按它最弱的分项测试和公开限制"
            : "按来源的 Watch out for"}
          ，都不影响排名。{boardKey === "models" ? "逐项条长按两者中较高者为满格。" : ""}
        </p>
        <p className="mt-1">
          数据日期：{board.asOf} · 来源：
          <a
            href={board.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline"
            style={{ color: "var(--accent)" }}
          >
            {board.sourceName} ↗
          </a>
        </p>
      </footer>
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("models");
  const [direction, setDirection] = useState<"left" | "right">("right");
  const switchTab = useCallback(
    (next: Tab) => {
      if (next === tab) return;
      setDirection(
        TAB_ORDER.indexOf(next) > TAB_ORDER.indexOf(tab) ? "right" : "left",
      );
      setTab(next);
      // Native tab behaviour: each board opens at its top instead of
      // wherever the previous board was scrolled to.
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    },
    [tab],
  );
  const rankings = useQuery({
    queryKey: ["rankings"],
    queryFn: () => api.getRankings({}),
  });
  const refresh = useMutation({
    mutationFn: () => api.refreshRankings({}),
    onError: () => {},
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["rankings"] }),
  });
  const data = rankings.data;

  return (
    <div className="liquid-bg relative min-h-screen overflow-x-clip">
      <GlassBackdrop />
      <SafeAreaTopScrim backgroundColor="transparent" />
      <main className="relative mx-auto w-full max-w-2xl px-4 pb-32 pt-2" style={{ zIndex: 1 }}>
        <div className="glass mt-2 flex items-center justify-between gap-3 rounded-[24px] px-4 py-3.5">
          <div>
            <h1
              className="text-[23px] font-black leading-tight text-[var(--text)]"
              style={{ fontFamily: HEAD_FONT }}
            >
              AI 排名 · 前十名
            </h1>
            <p className="mt-0.5 text-[13px] text-[var(--dim)]">
              榜单完全按公开分数排序 · 「马上推出」是挑的有潜力的新模型
            </p>
          </div>
          <button
            type="button"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending}
            className="glass seg-label shrink-0 rounded-full px-4 py-2 text-sm font-bold text-[var(--text)] disabled:opacity-50"
            style={{ minHeight: 40 }}
          >
            {refresh.isPending ? (
              <>
                <span aria-hidden="true" className="spin-soft mr-1.5">
                  ↻
                </span>
                刷新中…
              </>
            ) : (
              "刷新排名"
            )}
          </button>
        </div>

        <RefreshStatusLine
          status={data?.status}
          mutation={refresh}
          locale="zh-CN"
          text={{
            refreshing: "正在重新查最新排名…",
            updated: "已更新 · {time}",
            lastUpdated: "上次更新 · {time}",
            failed: "这次刷新没成功，先看下面这份（日期标在榜单底部）",
            slow: "查得有点慢，再等一下…",
          }}
          className="px-1 pb-2 pt-3 text-[13px] text-[var(--dim)]"
        />

        {rankings.isPending && (
          <p className="glass rounded-[22px] px-4 py-10 text-center text-[var(--dim)]">
            正在打开榜单…
          </p>
        )}
        {rankings.error && (
          <div className="glass rounded-[22px] px-4 py-10 text-center">
            <p className="text-[var(--text)]">榜单没打开，再试一次吧</p>
            <button
              type="button"
              onClick={() => rankings.refetch()}
              className="glass seg-label mt-3 rounded-full px-4 py-2 text-sm font-bold text-[var(--text)]"
              style={{ minHeight: 40 }}
            >
              重新打开
            </button>
          </div>
        )}
        {data && tab === "upcoming" && (
          <UpcomingView
            key="upcoming"
            asOf={data.upcoming.asOf}
            entries={data.upcoming.entries}
            direction={direction}
          />
        )}
        {data && tab === "compare" && (
          <CompareView
            key="compare"
            models={data.models}
            agents={data.agents}
            direction={direction}
          />
        )}
        {data && tab !== "upcoming" && tab !== "compare" && (
          <BoardView
            key={tab}
            board={tab === "models" ? data.models : data.agents}
            tab={tab}
            modelsBoard={data.models}
            direction={direction}
          />
        )}
      </main>
      <nav
        aria-label="榜单切换"
        className="fixed inset-x-4 bottom-safe-offset-4 z-40 mx-auto w-auto max-w-2xl"
      >
        <SegmentedControl
          options={MAIN_TAB_OPTIONS}
          value={tab}
          onChange={switchTab}
          ariaLabel="选择榜单"
          role="tablist"
          fontSize={15}
          minHeight={52}
        />
      </nav>
    </div>
  );
}
