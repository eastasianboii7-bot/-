// AI 排名: two top-10 boards — 所有 AI (models, Artificial Analysis
// Intelligence Index) and Agent AI (personal agents ranking). Rankings are
// strictly objective: order and scores are copied from the published source
// with no subjective adjustment, club membership, or personal preference.
// Agent entries additionally carry a factual form label （云端 Agent / 短信助理 /
// 助理软件 …) and Pachat group-join status checked against Pachat's own list;
// those labels never affect rank. Model entries additionally carry the nine
// AA Intelligence Index component test results （知识工作/编程/科学/通识） for
// their best reasoning config, parsed deterministically from BenchLeader's
// per-model pages (which republish Artificial Analysis' runs); raw scores
// and ranks only, never recomputed into category indices. Every entry also
// carries a "最擅长" (best-at) label with a sourced note — what it is best
// at, which may sit outside this board's metrics entirely (e.g. GPT's
// video/3D scene creation vs the intelligence index); labels are checked
// annotation metadata and never affect rank or score. Snapshots are
// stored in board_snapshots; the initial snapshot is the researched
// 2026-12-13 data, and refreshRankings re-searches the web weekly (cron) or
// on demand, replacing a board only after strict validation.

import {
defineAction,
refreshData,
refreshStatus,
refreshStatusSchema,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { and, desc, eq, notInArray } from "drizzle-orm";
import * as schema from "./schema";

const REFRESH_KEY = "rankings";

// One AA Intelligence Index component test result for a model's best
// reasoning config: raw published score plus its rank among every model
// configuration measured on that test. `label` is the test name as
// published (version included, e.g. "Terminal-Bench 4.1").
const componentSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  score: z.number(),
  rank: z.number().int().positive(),
});
type ComponentScore = z.infer<typeof componentSchema>;

const entrySchema = z.object({
  name: z.string().min(1),
  maker: z.string().min(1),
  score: z.number(),
  note: z.string(),
  tag: z.string().nullable(),
  // Agent-board factual labels; null on the models board. Defaults keep
  // snapshots stored before these fields existed parseable.
  kind: z.string().nullable().default(null),
  groupStatus: z.string().nullable().default(null),
  groupNote: z.string().nullable().default(null),
  // Models-board detail: best reasoning config (e.g. "max"), its nine
  // component test results, and the BenchLeader model page they came from.
  // Null on the agents board and when the source has no component data.
  config: z.string().nullable().default(null),
  components: z.array(componentSchema).nullable().default(null),
  detailUrl: z.string().nullable().default(null),
  // What this entry is best at, with a sourced explanation. May be outside
  // the board's ranking metrics; presentation metadata only, never rank.
  bestAt: z.string().nullable().default(null),
  bestAtNote: z.string().nullable().default(null),
  bestAtSourceName: z.string().nullable().default(null),
  bestAtSourceUrl: z.string().nullable().default(null),
  // Weakness / watch-out, for the compare page. Models: weakest component
  // tests + published limits. Agents: the source's "Watch out for".
  weakness: z.string().nullable().default(null),
  weaknessNote: z.string().nullable().default(null),
  weaknessSourceName: z.string().nullable().default(null),
  weaknessSourceUrl: z.string().nullable().default(null),
  // Agent-board category subscores (source's six weighted categories).
  subScores: z
    .array(z.object({ key: z.string(), label: z.string(), score: z.number() }))
    .nullable()
    .default(null),
});
type Entry = z.infer<typeof entrySchema>;

const highlightSchema = z.object({
  title: z.string().min(1),
  date: z.string(),
  body: z.string(),
  sourceName: z.string(),
  sourceUrl: z.string(),
});
type Highlight = z.infer<typeof highlightSchema>;

const payloadSchema = z.object({
  entries: z.array(entrySchema),
  highlight: highlightSchema.nullable(),
});
// Input type: defaulted entry fields may be omitted when constructing a
// payload to store; parsing a stored payload applies the defaults.
type Payload = z.input<typeof payloadSchema>;

interface BoardSeed {
  payload: Payload;
  asOf: string;
  sourceName: string;
  sourceUrl: string;
  methodology: string;
}

// Researched 2026-12-13. Models: Artificial Analysis Intelligence Index v5
// via BenchLeader, deduped to each model's best reasoning config.
// Agents: bestpersonalagents.com personal-agents ranking, updated 2026-12-13.
const INITIAL: Record<"models" | "agents", BoardSeed> = {
  models: {
    asOf: "2026-12-22",
    sourceName: "Artificial Analysis 智能指数 v5.1（BenchLeader 整理）",
    sourceUrl: "https://www.benchleader.com/benchmarks/aa_intelligence_index_v5",
    methodology:
      "按 Artificial Analysis 智能指数 v5.1 排名（2026年12月18日起的现行版）：9 项独立评测，知识工作、编程、科学、通识各占 25%。同一模型只取最高分的推理档位，所以一个模型只占一个名次。共 110 个模型配置参评。v5.1 把 CritPt 换成 FrontierPhysics 并升级两项办公评测，分数整体约降 3 分，不能和旧版直接比。本榜按原分数呈现，不做主观调整。",
    payload: {
      highlight: {
        title: "Claude Opus 5.6 · 12月21日新发布，登顶第 1",
        date: "2026-12-21",
        body: "Anthropic 于 12 月 21 日同时发布 Opus 5.6 与 Sonnet 5.6：Opus 5.6 以 64.8 分排第 1，领先 Claude Fable 5.2（61.6）和 GPT-6.3 Astra（61.5）；Sonnet 5.6 以 59.1 分排第 4，并成为 Claude 免费版默认模型。价格与上一代相同。另：OpenAI 同日推出的 GPT-Ada 只给受邀企业、没有公开榜单分数，所以不在本榜里——它在「马上推出」页有说明。",
        sourceName: "MacRumors 发布报道",
        sourceUrl: "https://www.macrumors.com/2026/12/21/anthropic-claude-opus-5-6/",
      },
      entries: [
        { name: "Claude Opus 5.6", maker: "Anthropic", score: 64.8, note: "12月21日新发布 · 本榜智能指数最高分", tag: "NEW", kind: null, groupStatus: null, groupNote: null },
        { name: "Claude Fable 5.2", maker: "Anthropic", score: 61.6, note: "Fable 系列模型", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "GPT-6.3 Astra", maker: "OpenAI", score: 61.5, note: "12月11日发布 · 原生音视频理解 · 持续模式最长 24 小时", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Claude Sonnet 5.6", maker: "Anthropic", score: 59.1, note: "12月21日新发布 · Claude 免费版默认模型", tag: "NEW", kind: null, groupStatus: null, groupNote: null },
        { name: "Gemini 4 Neon", maker: "Google", score: 59.1, note: "与 Claude Sonnet 5.6 同为 59.1 分，按来源顺序排在其后", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Claude Opus 5.5", maker: "Anthropic", score: 55.1, note: "Claude Opus 系列上一代", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Gemini 4 Carbon", maker: "Google", score: 55.1, note: "与 Claude Opus 5.5 同为 55.1 分，按来源顺序排在其后", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Gemini Helium", maker: "Google", score: 54.8, note: "12月18日新发布 · 快速档，接替 Gemini 4 Hydrogen", tag: "NEW", kind: null, groupStatus: null, groupNote: null },
        { name: "GPT-6.2 Sol", maker: "OpenAI", score: 53.8, note: "Sol 系列模型", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Claude Sonnet 5.5", maker: "Anthropic", score: 52.0, note: "Claude Sonnet 系列上一代", tag: null, kind: null, groupStatus: null, groupNote: null },
      ],
    },
  },
  agents: {
    asOf: "2026-12-21",
    sourceName: "Best Personal Agents 个人 Agent 排名",
    sourceUrl: "https://bestpersonalagents.com/",
    methodology:
      "按 Best Personal Agents 的个人 Agent 排名（共 22 个参评，2026年12月21日更新）：办事能力 30%、覆盖范围 15%、懂你程度 15%、安全与控制 15%、性价比 15%、信任 10%，满分 10 分。只收「替你办事就是本体」的 Agent，聊天助手里的 Agent 模式不算。这是第三方公布的加权综合分，本榜按原分数与原顺序呈现，不做主观调整。",
    payload: {
      highlight: null,
      entries: [
        { name: "Meta Muse", maker: "Meta", score: 8.4, note: "订票、购物、邮件、表单；发送和付款前需批准", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Instinct", maker: "Spear Street Technology", score: 8.0, note: "发短信就能让它订票、买东西、打电话 · 还在邀请制", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Hark Pro", maker: "Hark", score: 7.9, note: "主动型，能在真实网站上下单、付款、订票", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Pally", maker: "Pally Technologies", score: 7.9, note: "免费的短信 Agent，能订票、打电话、追退款", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Grok Bot", maker: "SpaceXAI (xAI)", score: 7.7, note: "多个 Bot 分工，可执行定时任务", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "OpenClaw", maker: "开源项目", score: 7.4, note: "自己搭在电脑上，记忆留在本地，要懂一点技术", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Comma", maker: "Comma（开源）", score: 7.3, note: "开源，有应用与托管版，偏工作任务", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Poke", maker: "The Interaction Company", score: 7.1, note: "通过短信提醒邮箱和日历事项；不浏览网页结账", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Rene", maker: "Rene", score: 7.0, note: "能和朋友的 Agent 互相协调、安排计划", tag: null, kind: null, groupStatus: null, groupNote: null },
        { name: "Ollie", maker: "Ollie", score: 7.0, note: "管全家的日程、邮件和账单", tag: null, kind: null, groupStatus: null, groupNote: null },
      ],
    },
  },
};

// Factual form + Pachat group-join labels for the agent board, checked
// 2026-12-13 against Pachat's own supported-agents list (https://pachat.ai/)
// and each product's published form. These labels are presentation metadata
// only: they never change order or scores. Note on #2/#3: Instinct IS on
// Pachat's list, but it is invite-only, so without an account it cannot join
// yet — its everyday form is a text/call personal assistant. Hark Pro is not
// on Pachat's list; it is assistant software (web/iOS/Android app).
interface AgentAnnotation {
  maker: string;
  kind: string;
  groupStatus: string;
  groupNote: string;
  note: string;
}
const AGENT_ANNOTATIONS: Record<string, AgentAnnotation> = {
  "meta muse": {
    maker: "Meta",
    kind: "云端 Agent",
    groupStatus: "可进 Pachat 群",
    groupNote: "在 Pachat 官方可进群名单中。",
    note: "订票、购物、邮件、表单；发送和付款前需批准",
  },
  instinct: {
    maker: "Spear Street Technology",
    kind: "短信助理 · 邀请制",
    groupStatus: "暂无法进群",
    groupNote:
      "Pachat 官方名单列有 Instinct，但它仍是邀请制、价格未公布；没有账号就无法进群。日常形态是发短信或打电话的个人助理。",
    note: "通过短信或电话订票、购物、取消订阅；邀请制",
  },
  "hark pro": {
    maker: "Hark",
    kind: "助理软件",
    groupStatus: "无法进群",
    groupNote:
      "不在 Pachat 官方可进群名单中。形态是网页 / iOS / Android 助理软件，靠云端浏览器办事；暂不能打电话，也没有短信渠道。",
    note: "Handoff 在真实网站下单、付款、订票；会主动提出任务",
  },
  pally: {
    maker: "Pally Technologies",
    kind: "短信助理",
    groupStatus: "未在 Pachat 名单",
    groupNote: "未见 Pachat 官方进群支持记录。",
    note: "免费短信助理，可订票、打电话、追退款；网站任务需付费 Cloud Mac",
  },
  "grok bot": {
    maker: "SpaceXAI (xAI)",
    kind: "云端 Agent",
    groupStatus: "可进 Pachat 群",
    groupNote: "在 Pachat 官方可进群名单中。",
    note: "多个 Bot 分工，可执行定时任务",
  },
  openclaw: {
    maker: "开源项目",
    kind: "开源 Agent · 自托管",
    groupStatus: "可进 Pachat 群",
    groupNote: "在 Pachat 官方可进群名单中；需自行部署在电脑上。",
    note: "自托管，记忆留在本地；需要一定技术设置",
  },
  comma: {
    maker: "Comma（开源）",
    kind: "开源 Agent",
    groupStatus: "未在 Pachat 名单",
    groupNote: "未见 Pachat 官方进群支持记录。",
    note: "开源，有应用与托管版，偏工作任务",
  },
  poke: {
    maker: "The Interaction Company",
    kind: "短信助理",
    groupStatus: "未在 Pachat 名单",
    groupNote: "未见 Pachat 官方进群支持记录。",
    note: "通过短信提醒邮箱和日历事项；不浏览网页结账",
  },
  rene: {
    maker: "Rene",
    kind: "短信助理",
    groupStatus: "未在 Pachat 名单",
    groupNote: "未见 Pachat 官方进群支持记录；其 Agent 间协调是在 Rene 体系内。",
    note: "可与他人的 Rene 协调安排计划",
  },
  ollie: {
    maker: "Ollie",
    kind: "家庭助理",
    groupStatus: "未在 Pachat 名单",
    groupNote: "未见 Pachat 官方进群支持记录。",
    note: "管理家庭日程、邮件和账单",
  },
};

function annotateAgentEntry(entry: Entry): Entry {
  const annotation = AGENT_ANNOTATIONS[entry.name.toLowerCase()];
  if (annotation) return { ...entry, ...annotation };
  return {
    ...entry,
    kind: entry.kind ?? "个人 Agent",
    groupStatus: entry.groupStatus ?? "未确认可进群",
    groupNote: entry.groupNote ?? "未在已核对的 Pachat 官方名单中确认；不影响排名。",
  };
}

// Objective presentation for snapshots stored before this edit: strip the
// personal/club framing from known entries without touching order or scores.
const MODEL_NOTE_OVERRIDES: Record<string, string> = {};

// Component test results for the 2026-12-22 top 10 (AA index v5.1), read that day from each
// model's BenchLeader page (AA-run rows, best reasoning config; raw score +
// rank among all measured configurations). Snapshots stored before the
// components field existed get these merged in on read; refreshRankings
// parses fresh values into new snapshots. Terminal-Bench is the 4.1 (AA)
// row for every model — the version AA's current index uses and the only
// AA row newer models have. Tuple order: briefcase, automation, gdppdf,
// frontiercode, terminalbench, tbscience, critpt, omniscience, hle.
const COMPONENT_LABELS: Record<string, string> = {
  briefcase: "AA-Briefcase v1.1",
  automation: "AutomationBench",
  gdppdf: "GDP.pdf",
  frontiercode: "FrontierCode 2.0",
  terminalbench: "Terminal-Bench 4.1",
  tbscience: "Terminal-Bench-Science 0.1",
  frontierphysics: "FrontierPhysics",
  omniscience: "AA-Omniscience v1.1",
  hle: "HLE-Diamond",
};
type ComponentTuple = [key: string, score: number, rank: number];
function comps(tuples: ComponentTuple[]): ComponentScore[] {
  return tuples.map(([key, score, rank]) => ({
    key,
    label: COMPONENT_LABELS[key] ?? key,
    score,
    rank,
  }));
}
interface ModelDetail {
  config: string;
  detailUrl: string;
  components: ComponentScore[];
}
const MODEL_DETAILS: Record<string, ModelDetail> = {
  "claude opus 5.6": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/claude-opus-5-6#max",
    components: comps([
      ["briefcase", 1757, 4], ["automation", 91.8, 1], ["gdppdf", 42.0, 33],
      ["frontiercode", 50.9, 7], ["terminalbench", 73.2, 1], ["tbscience", 77.6, 7],
      ["frontierphysics", 34.4, 2], ["omniscience", 68.8, 1], ["hle", 75.9, 2],
    ]),
  },
  "claude fable 5.2": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/claude-fable-5-2#max",
    components: comps([
      ["briefcase", 1778, 3], ["automation", 81.3, 12], ["gdppdf", 43.6, 21],
      ["frontiercode", 48.8, 11], ["terminalbench", 61.6, 20], ["tbscience", 73.3, 10],
      ["frontierphysics", 32.9, 3], ["omniscience", 66.8, 3], ["hle", 80.2, 1],
    ]),
  },
  "gpt-6.3 astra": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/gpt-6-3-astra#max",
    components: comps([
      ["briefcase", 1748, 7], ["automation", 82.4, 10], ["gdppdf", 47.6, 6],
      ["frontiercode", 48.4, 12], ["terminalbench", 66.2, 6], ["tbscience", 82.9, 1],
      ["frontierphysics", 35.2, 1], ["omniscience", 43.2, 39], ["hle", 73.9, 6],
    ]),
  },
  "claude sonnet 5.6": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/claude-sonnet-5-6#max",
    components: comps([
      ["briefcase", 1731, 10], ["automation", 83.4, 9], ["gdppdf", 39.2, 60],
      ["frontiercode", 48.9, 10], ["terminalbench", 62.6, 17], ["tbscience", 70.5, 14],
      ["frontierphysics", 26.0, 10], ["omniscience", 61.8, 11], ["hle", 65.7, 22],
    ]),
  },
  "gemini 4 neon": {
    config: "xhigh",
    detailUrl: "https://www.benchleader.com/models/gemini-4-neon#xhigh",
    components: comps([
      ["briefcase", 1691, 15], ["automation", 89.3, 2], ["gdppdf", 41.0, 47],
      ["frontiercode", 44.4, 24], ["terminalbench", 65.2, 10], ["tbscience", 70.0, 15],
      ["frontierphysics", 24.6, 15], ["omniscience", 54.8, 16], ["hle", 71.3, 10],
    ]),
  },
  "claude opus 5.5": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/claude-opus-5-5#max",
    components: comps([
      ["briefcase", 1787, 2], ["automation", 64.7, 68], ["gdppdf", 39.4, 58],
      ["frontiercode", 46.9, 17], ["terminalbench", 59.1, 30], ["tbscience", 59.0, 33],
      ["frontierphysics", 23.9, 17], ["omniscience", 48.1, 23], ["hle", 67.9, 16],
    ]),
  },
  "gemini 4 carbon": {
    config: "high",
    detailUrl: "https://www.benchleader.com/models/gemini-4-carbon#high",
    components: comps([
      ["briefcase", 1611, 45], ["automation", 77.5, 24], ["gdppdf", 41.2, 45],
      ["frontiercode", 40.6, 36], ["terminalbench", 66.2, 6], ["tbscience", 64.8, 24],
      ["frontierphysics", 12.7, 43], ["omniscience", 53.5, 18], ["hle", 69.1, 12],
    ]),
  },
  "gemini helium": {
    config: "xhigh",
    detailUrl: "https://www.benchleader.com/models/gemini-helium#xhigh",
    components: comps([
      ["briefcase", 1751, 5], ["automation", 85.2, 6], ["gdppdf", 37.4, 69],
      ["frontiercode", 40.2, 38], ["terminalbench", 61.6, 20], ["tbscience", 59.0, 33],
      ["frontierphysics", 20.1, 25], ["omniscience", 48.0, 24], ["hle", 64.7, 23],
    ]),
  },
  "gpt-6.2 sol": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/gpt-6-2-sol#max",
    components: comps([
      ["briefcase", 1607, 47], ["automation", 68.9, 54], ["gdppdf", 44.8, 15],
      ["frontiercode", 44.4, 25], ["terminalbench", 60.1, 26], ["tbscience", 67.6, 17],
      ["frontierphysics", 21.8, 22], ["omniscience", 40.4, 51], ["hle", 64.0, 24],
    ]),
  },
  "claude sonnet 5.5": {
    config: "max",
    detailUrl: "https://www.benchleader.com/models/claude-sonnet-5-5#max",
    components: comps([
      ["briefcase", 1804, 1], ["automation", 69.3, 51], ["gdppdf", 44.0, 19],
      ["frontiercode", 41.9, 31], ["terminalbench", 65.2, 10], ["tbscience", 53.3, 41],
      ["frontierphysics", 23.4, 18], ["omniscience", 30.5, 72], ["hle", 53.3, 49],
    ]),
  },
};

// "最擅长" labels, checked 2026-12-13. Models: each maker's published
// positioning / launch material (which often names strengths the AA index
// does not measure, e.g. GPT-6.3 Astra's video/animation/3D scene work).
// Agents: the ranking source's own "Good at" assessment. Wording attributes
// the claim to its source; labels never change order or scores. Entries a
// future refresh adds get their label from the extraction evidence instead,
// or stay null until checked.
interface Strength {
  bestAt: string;
  bestAtNote: string;
  bestAtSourceName: string;
  bestAtSourceUrl: string;
}
const MODEL_STRENGTHS: Record<string, Strength> = {
  "claude opus 5.6": {
    bestAt: "编程、长任务与 3D 视觉设计",
    bestAtNote:
      "Anthropic 定位为编程、分析与设计的主力：视觉与空间感知明显进步，能构建仿真与可视化、制作 3D 模型，同日还推出了用文字描述生成 3D 模型、可导出 3D 打印的 Claude 3D Builds。本榜分项里办公自动化与终端编程都是全部配置第 1 名。价格与 Opus 5.5 相同。",
    bestAtSourceName: "MacRumors 发布报道",
    bestAtSourceUrl: "https://www.macrumors.com/2026/12/21/anthropic-claude-opus-5-6/",
  },
  "claude sonnet 5.6": {
    bestAt: "免费就能用的日常主力",
    bestAtNote:
      "它是 Claude 免费版的新默认模型，价格只有 Opus 5.6 的一半，面向邮件、表格、文档与常规代码修改等日常工作；Anthropic 称其编程表现胜过 GPT-6.3 Astra（厂商自测）。",
    bestAtSourceName: "Reuters 发布报道",
    bestAtSourceUrl:
      "https://www.reuters.com/technology/anthropic-launches-claude-56-models-with-tighter-safeguards-2026-12-21/",
  },
  "gemini helium": {
    bestAt: "快而便宜的快速档",
    bestAtNote:
      "接替 Gemini 4 Hydrogen 的快速模型：100 万 token 上下文、五档思考强度，Google 称输出 token 比 Hydrogen 少 40% 以上，API 有免费档；智能指数 54.8 分已接近上一代 Opus/Carbon 档。",
    bestAtSourceName: "2026年12月 AI 发布汇总",
    bestAtSourceUrl: "https://ai.vi.ki/ai-releases-december-2026",
  },
  "claude fable 5.2": {
    bestAt: "最难的长时技术活",
    bestAtNote:
      "Anthropic 把它定位为啃最难技术活的一档：数小时的 Agent 任务、大型重构与深度研究；本榜分项里专家问答仍是全部配置第 1 名。它只读图文、只输出文字，不能生成图片。",
    bestAtSourceName: "Claude Fable 5.2 能力介绍",
    bestAtSourceUrl: "https://emergent.sh/learn/what-is-claude-fable-5-2",
  },
  "gpt-6.3 astra": {
    bestAt: "视觉设计、视频动画与场景制作",
    bestAtNote:
      "这正是智能指数测不到的部分：OpenAI 官方称它是其迄今最适合加速创意工作的模型，在视频和动画的创作与编辑上更忠实于分镜脚本、动作更自然，能根据构想对场景进行精准修改，制作动画时还会构建自定义渲染器并微调光照——是靠视觉推理加编程来做，不是专门的视频生成模型。公开演示里有用 Blender 搭建 3D 场景、渲染成片的例子；它还首次原生理解声音与动态。",
    bestAtSourceName: "OpenAI 官方发布",
    bestAtSourceUrl: "https://openai.com/zh-Hans-CN/index/introducing-gpt-6-3-astra/",
  },
  "gpt-6.2 astra": {
    bestAt: "3D / CAD 与专业文档产出",
    bestAtNote:
      "OpenAI 面向高难度专业工作的旗舰：按模板做幻灯片、工作簿和文档，电脑使用细化到 CAD 与仿真工具的零件级；第三方 AA-3D 互动 3D 偏好评测中排第一。",
    bestAtSourceName: "DataCamp：GPT-6.2 Astra 与 Sol",
    bestAtSourceUrl: "https://www.datacamp.com/zh/blog/gpt-6-2-astra-and-sol",
  },
  "gemini 4 neon": {
    bestAt: "长视频与多模态材料一起分析",
    bestAtNote:
      "原生接收文本、图片、音频、视频和 Office/PDF 文档，可把演示视频、截图和需求文档放进同一次任务整理成带时间点与页码的表格；长视频理解是其发布对比中的领先项，本榜办公自动化分项排全部配置第 2 名。",
    bestAtSourceName: "Gemini 4 Neon 发布介绍",
    bestAtSourceUrl: "https://notes.kamacoder.com/llm/news/gemini-4-neon.html",
  },
  "gemini 4 carbon": {
    bestAt: "高难度长程推理与多智能体协作",
    bestAtNote:
      "Google 定位为家族最强推理模型，攻复杂调试、科学探索与网络安全；配合 Antigravity 的 /swarm 多智能体编排做过交互式 3D 建筑重建等长程项目。代价是想得更多、token 消耗更大，官方不建议日常任务用它。",
    bestAtSourceName: "Gemini 4 Carbon 发布报道",
    bestAtSourceUrl:
      "https://publictechnews.com/google-launches-gemini-4-carbon-advanced-ai-model-excelling-in-cybersecurity-scientific-research-and/",
  },
  "claude opus 5.5": {
    bestAt: "复杂开放式长任务的判断",
    bestAtNote:
      "Anthropic 的日常主力档：长时间自主 Agent、大型代码迁移与审计、重视觉的 computer-use 工作流；本榜知识工作分项 AA-Briefcase 仍排全部配置第 2 名。",
    bestAtSourceName: "Opus 5.5 与 Sonnet 5.5 对比",
    bestAtSourceUrl: "https://apib.ai/blog/claude-opus-5-5-vs-sonnet-5-5",
  },
  "gpt-6.2 sol": {
    bestAt: "高性价比的日常主力",
    bestAtNote:
      "OpenAI 定位为「高效、全能的日常工作模型」：多步骤 Agent 工作流、日常编程与清晰自然的写作，编程表现接近 Astra 而 token 价格约为其四分之一；支持图片理解，不支持音视频输入。",
    bestAtSourceName: "GPT-6.2 Sol 模型介绍",
    bestAtSourceUrl: "https://global.modelmesh.info/zh/model/openai/gpt-6.2-sol",
  },
  "gpt-6 astra": {
    bestAt: "最难的科学研究任务",
    bestAtNote:
      "Astra 系列初代旗舰；OpenAI 自己的分工建议里，最难的科研任务仍指向 Astra 档，日常复杂工作则交给更便宜的 Sol 档。",
    bestAtSourceName: "DataCamp：GPT-6.1 Sol 与 Astra 分工",
    bestAtSourceUrl: "https://www.datacamp.com/zh/blog/gpt-6-1-sol",
  },
  "claude sonnet 5.5": {
    bestAt: "范围明确的日常任务快速交付",
    bestAtNote:
      "Anthropic 称它最擅长边界清晰的日常工作：修 bug、按规格实现功能、做精致的文档/幻灯片/表格；价格为 Opus 5.5 的一半，本榜知识工作分项 AA-Briefcase 排全部配置第 1 名。",
    bestAtSourceName: "Opus 5.5 与 Sonnet 5.5 对比",
    bestAtSourceUrl: "https://apib.ai/blog/claude-opus-5-5-vs-sonnet-5-5",
  },
  "gpt-6.1 sol": {
    bestAt: "接近旗舰、成本约五分之一",
    bestAtNote:
      "OpenAI 称它在智能体编程、电脑操作与专业工作上接近 GPT-6 Astra，标准价约为其五分之一，适合当长工具调用循环的默认执行模型；最难科研仍留给 Astra。",
    bestAtSourceName: "DataCamp：GPT-6.1 Sol",
    bestAtSourceUrl: "https://www.datacamp.com/zh/blog/gpt-6-1-sol",
  },
};
const AGENT_STRENGTHS: Record<string, Strength> = {
  "meta muse": {
    bestAt: "全面办事 + 安全批准",
    bestAtNote:
      "来源称它是最完整的个人 Agent：订票、购物、邮件、表单都能在自己的云端电脑上办，发送和付款前先批准并留完整审计记录。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  instinct: {
    bestAt: "短信 / 电话全程代办",
    bestAtNote:
      "来源称它是最能干的短信型代办：订票、购买、取消都自己完成，用你批准的一次性虚拟卡付款，还能打电话给商家；其「办事能力」分项 9.0 为全榜最高。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  "hark pro": {
    bestAt: "主动提任务 + 真实网站下单",
    bestAtNote:
      "Handoff 能在真实网站上下单、付款、订票，会在你开口前先提出任务；每个套餐（含免费档）都有全部功能。暂不能打电话、没有短信渠道。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  pally: {
    bestAt: "免费短信代办 + 追退款",
    bestAtNote:
      "来源称它是最好的免费短信 Agent：订票、打电话给商家、追退款，重要动作前先问你；网站类任务需付费 Cloud Mac。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  "grok bot": {
    bestAt: "定时例行任务、多 Bot 分工",
    bestAtNote:
      "强在能教一次、反复跑的例行任务：多个 Bot 在持久云端电脑上用你的真实应用分工干活，按计划执行，批准可设一次/总是/拒绝。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  openclaw: {
    bestAt: "本地记忆、自托管、可换任意模型",
    bestAtNote:
      "来源称它是对愿意自己动手的人最强的：记忆留在自己电脑上，活在 20 多个聊天应用里，能按计划自主行动，可用包括本地模型在内的任意 AI 模型。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  comma: {
    bestAt: "最容易上手的开源 Agent",
    bestAtNote:
      "开源但不用先啃终端：有托管免费档和网页/Mac/Windows/Android 应用，想完全掌控时可 Docker 自托管；偏工作任务。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  poke: {
    bestAt: "盯邮箱日历、主动提醒",
    bestAtNote:
      "来源称它是最自然的相处型 Agent：像朋友一样发短信，盯着你的邮箱和日历，有事主动先找你；不浏览网页、不能替你结账。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  rene: {
    bestAt: "Agent 之间互相协调",
    bestAtNote:
      "招牌想法是 Agent 对 Agent 协调：你的 Rene 能和朋友的 Rene 商量安排计划；订票或发送前先问你，不接触你的密码。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
  ollie: {
    bestAt: "全家共享的家庭事务",
    bestAtNote:
      "来源称它是最强的家庭 Agent：全家在一个群聊里，它不只提醒，还能订购、取消和付账单；按消息计费，用得多会贵。",
    bestAtSourceName: "Best Personal Agents 的 Good at",
    bestAtSourceUrl: "https://bestpersonalagents.com/",
  },
};


// "缺点" labels for the compare page, checked 2026-12-22. Models: grounded
// in their weakest AA component tests (ranks among all configurations, from
// MODEL_DETAILS) plus published limits; source is the BenchLeader model
// page unless a launch report is named. Agents: the ranking source's own
// "Watch out for" list. Labels never affect rank or score.
interface Weakness {
  weakness: string;
  weaknessNote: string;
  weaknessSourceName: string;
  weaknessSourceUrl: string;
}
const MODEL_WEAKNESSES: Record<string, Weakness> = {
  "claude opus 5.6": {
    weakness: "长篇专业文档问答相对弱 · 护栏会拦截部分请求",
    weaknessNote:
      "九项里最弱的是 GDP.pdf（长篇专业文档问答，42.0%，全部配置第 33 名）。另外生物、网络安全、密码学和大模型预训练研究类请求会被护栏拦截并转交旧模型；只在付费套餐里。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/claude-opus-5-6#max",
  },
  "claude fable 5.2": {
    weakness: "只输出文字 · 终端编程相对弱",
    weaknessNote:
      "它只读图文、只输出文字，不能生成图片或视频。分项里终端编程 Terminal-Bench 61.6%（第 20 名）明显弱于 Opus 5.6 的 73.2%（第 1 名），价格也是全榜最贵一档。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/claude-fable-5-2#max",
  },
  "gpt-6.3 astra": {
    weakness: "事实问答容易幻觉",
    weaknessNote:
      "AA-Omniscience（事实问答，准确率与少幻觉）只有 43.2，全部配置第 39 名，远低于 Opus 5.6 的 68.8（第 1 名）——答得强，但事实可靠性是它最大的短板；价格也是最贵一档。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/gpt-6-3-astra#max",
  },
  "claude sonnet 5.6": {
    weakness: "科学研究类明显弱于旗舰",
    weaknessNote:
      "专家问答 HLE-Diamond 65.7%（第 22 名）、研究级物理 FrontierPhysics 26.0%（第 10 名），和 Opus 5.6 的 75.9% / 34.4% 有明显差距；护栏同样会拦截生物、网络安全、密码学类请求。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/claude-sonnet-5-6#max",
  },
  "gemini 4 neon": {
    weakness: "研究级物理与长文档问答弱",
    weaknessNote:
      "FrontierPhysics 24.6%（第 15 名）、GDP.pdf 41.0%（第 47 名）是它的弱项；强项在办公自动化和多模态，不在硬科学。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/gemini-4-neon#xhigh",
  },
  "claude opus 5.5": {
    weakness: "办公流程自动化很弱",
    weaknessNote:
      "AutomationBench 只有 64.7%，全部配置第 68 名，是前十里这一项最差的；已被 Opus 5.6 全面超过，同价没理由选它。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/claude-opus-5-5#max",
  },
  "gemini 4 carbon": {
    weakness: "想得慢、费 token · 物理题弱",
    weaknessNote:
      "Google 自己不建议日常任务用它：想得更多、token 消耗更大。分项里 FrontierPhysics 只有 12.7%（第 43 名），是前十里最低的。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/gemini-4-carbon#high",
  },
  "gemini helium": {
    weakness: "科研流程与长文档问答弱",
    weaknessNote:
      "Terminal-Bench-Science 59.0%（第 33 名）、GDP.pdf 37.4%（第 69 名）；它是快速便宜档，硬科研和长文档不是它的活。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/gemini-helium#xhigh",
  },
  "gpt-6.2 sol": {
    weakness: "事实问答弱 · 不支持音视频输入",
    weaknessNote:
      "AA-Omniscience 40.4（第 51 名），幻觉风险高；只支持图片理解，不支持音频和视频输入，不像 Astra 能直接看视频听声音。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/gpt-6-2-sol#max",
  },
  "claude sonnet 5.5": {
    weakness: "事实问答与专家问答垫底",
    weaknessNote:
      "AA-Omniscience 30.5（第 72 名）、HLE-Diamond 53.3%（第 49 名），是前十里这两项最弱的；已被同价的 Sonnet 5.6 超过。",
    weaknessSourceName: "BenchLeader 模型页分项数据",
    weaknessSourceUrl: "https://www.benchleader.com/models/claude-sonnet-5-5#max",
  },
};
const AGENT_WEAKNESSES: Record<string, Weakness> = {
  "meta muse": {
    weakness: "要交出很深的权限 · 美国优先",
    weaknessNote:
      "来源提醒：它想要邮箱、日历、付款等深度权限且由 Meta 运营；报道称其 beta 电话有部分由真人完成；目前以美国为主，其他国家很少。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  instinct: {
    weakness: "邀请制 · 价格未公布",
    weaknessNote:
      "没有邀请进不去，价格没公布；评测者对隐私和责任问题有疑问；没有手机 App，只有短信、电话、Mac 和网页。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  "hark pro": {
    weakness: "不能打电话 · 没有短信渠道",
    weaknessNote:
      "2026 年 10 月才推出，很新；要邮箱、日历和银行卡权限才能好好干活；暂时不能打电话，也没有短信入口。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  pally: {
    weakness: "网站任务要付费 Cloud Mac",
    weaknessNote:
      "在网站上办事需要每月 95 美元的 Cloud Mac 附加服务；计划向商家收费（称商家不能付钱改变推荐）；退款全凭其裁量；公司很年轻。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  "grok bot": {
    weakness: "贵 · 没有免费档",
    weaknessNote:
      "每月 30 美元起、没有免费计划；用量池与 Grok、Cursor 共用；所有 Bot 共用同一套登录状态。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  openclaw: {
    weakness: "要自己搭 · 安全风险自担",
    weaknessNote:
      "安装要用终端、需要技术基础；它对你的电脑和账号有真实访问权，出错或被攻击的代价是真的；没有公司支持，模型费用另算。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  comma: {
    weakness: "偏工作 · 重度使用贵",
    weaknessNote:
      "更偏工作任务；Pro 重度使用年付每月 80 美元；资历浅；自托管仍需要一定技术。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  poke: {
    weakness: "不能替你下单结账",
    weaknessNote:
      "不浏览网页、不能替你买东西；真人代办在每月 199 美元的 Ultra 档；母公司 2026 年被收购，路线可能变。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  rene: {
    weakness: "很新 · 只有 Telegram 和 WhatsApp",
    weaknessNote:
      "刚推出、资历浅；付费价格未公布；只有 Telegram 和 WhatsApp 两个入口；订票靠浏览器加你的确认。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
  ollie: {
    weakness: "按消息计费 · 不能操作网站",
    weaknessNote:
      "每月 25 美元只有 150 条消息，用得多很贵；没有网站自动化；是为家庭设计的，个人用不划算。",
    weaknessSourceName: "Best Personal Agents 的 Watch out for",
    weaknessSourceUrl: "https://bestpersonalagents.com/",
  },
};

// Agent category subscores from the ranking source (2026-12-21 update):
// gets it done 30%, reach 15%, knows you 15%, safety & control 15%,
// value 15%, trust 10%. Tuple order matches AGENT_SUBSCORE_DEFS.
const AGENT_SUBSCORE_DEFS = [
  { key: "getsItDone", label: "办事能力" },
  { key: "reach", label: "覆盖范围" },
  { key: "knowsYou", label: "懂你程度" },
  { key: "safety", label: "安全与控制" },
  { key: "value", label: "性价比" },
  { key: "trust", label: "信任" },
];
const AGENT_SUBSCORES: Record<string, number[]> = {
  "meta muse": [8.5, 9.0, 8.5, 8.5, 8.5, 6.5],
  instinct: [9.0, 7.5, 8.5, 7.0, 8.0, 6.5],
  "hark pro": [8.5, 7.5, 8.0, 7.5, 8.5, 6.5],
  pally: [7.5, 8.5, 8.0, 8.0, 9.0, 6.0],
  "grok bot": [8.5, 8.0, 8.0, 7.5, 6.5, 6.5],
  openclaw: [8.0, 8.5, 8.0, 5.0, 8.0, 5.5],
  comma: [7.5, 8.0, 7.5, 6.5, 8.5, 5.0],
  poke: [6.5, 8.0, 7.5, 7.0, 7.5, 6.5],
  rene: [6.5, 7.0, 7.5, 7.5, 8.0, 5.0],
  ollie: [6.5, 7.5, 7.5, 7.5, 6.5, 6.5],
};

function applyWeakness(entry: Entry, board: "models" | "agents"): Entry {
  const weakness = (board === "models" ? MODEL_WEAKNESSES : AGENT_WEAKNESSES)[
    entry.name.toLowerCase()
  ];
  const sub = board === "agents" ? AGENT_SUBSCORES[entry.name.toLowerCase()] : undefined;
  return {
    ...entry,
    ...(weakness ?? {}),
    subScores: sub
      ? AGENT_SUBSCORE_DEFS.map((def, i) => ({ ...def, score: sub[i] ?? 0 }))
      : entry.subScores,
  };
}

function applyStrength(entry: Entry, board: "models" | "agents"): Entry {
  const strength = (board === "models" ? MODEL_STRENGTHS : AGENT_STRENGTHS)[
    entry.name.toLowerCase()
  ];
  return strength ? { ...entry, ...strength } : entry;
}

function presentEntry(entry: Entry, board: "models" | "agents"): Entry {
  if (board === "agents")
    return applyWeakness(applyStrength(annotateAgentEntry(entry), board), board);
  const note = MODEL_NOTE_OVERRIDES[entry.name.toLowerCase()];
  const detail = MODEL_DETAILS[entry.name.toLowerCase()];
  return applyWeakness(
    applyStrength(
      {
        ...entry,
      note: note ?? entry.note,
      kind: null,
      groupStatus: null,
      groupNote: null,
      config: entry.config ?? detail?.config ?? null,
      components: entry.components ?? detail?.components ?? null,
        detailUrl: entry.detailUrl ?? detail?.detailUrl ?? null,
      },
      board,
    ),
    board,
  );
}

function presentHighlight(highlight: Highlight | null): Highlight | null {
  return highlight;
}


// ---- 马上推出 (upcoming models) ----
// Hand-picked 2026-12-22 from announced / reported upcoming flagship models:
// near-term window, evidence strength, and a real chance to change the
// boards or open a new form. Status is labeled honestly — 已官宣 (the lab
// itself announced it) vs 传闻未确认 (reported/leaked, lab has not
// confirmed). Forecast scores are ModelTape's Epoch Capabilities Index
// estimates, not official figures. This page is a watchlist, not a ranking:
// order is by expected window.
const upcomingEntrySchema = z.object({
  name: z.string(),
  maker: z.string(),
  status: z.enum(["announced", "rumored"]),
  window: z.string(),
  potential: z.string(),
  watch: z.string(),
  forecast: z.string().nullable(),
  sourceName: z.string(),
  sourceUrl: z.string(),
});
type UpcomingEntry = z.infer<typeof upcomingEntrySchema>;

const UPCOMING_AS_OF = "2026-12-22";
const UPCOMING: UpcomingEntry[] = [
  {
    name: "Grok 4.8",
    maker: "xAI",
    status: "announced",
    window: "就在本周（12月21日那一周）",
    potential:
      "离现在最近的一个：马斯克 12 月 17 日说它「下周发布」，1.7 万亿参数，已在做强化学习。他自己把话说得很克制——比 Grok 4.7 大幅进步，但还不是领先模型。所以潜力不在登顶，而在看 xAI 这一代到底追到哪一步。",
    watch: "此前 11 月、12 月初的目标都跳票过；还没有任何官方跑分和价格。",
    forecast: "ModelTape 估计 ECI ≈164（161–168），约第 16 名水平",
    sourceName: "ModelTape 即将发布清单",
    sourceUrl: "https://modeltape.com/upcoming",
  },
  {
    name: "Grok 4.9",
    maker: "xAI",
    status: "announced",
    window: "2027年1月上半",
    potential:
      "1.8 万亿参数的循环（looped）架构——网络的一部分对每个 token 多跑几遍，训练数据也更好。马斯克说它 12 月下旬完成预训练、再过三四周发布。更后面还有一个 3.6 万亿参数的型号 12 月 24 日开始训练，那个才是他口中要和最强模型竞争的。",
    watch: "xAI 官方什么都没公布，信息全来自马斯克的帖子，他的 Grok 日期经常延期。",
    forecast: "ModelTape 估计 ECI ≈166（162–169），约第 15 名水平",
    sourceName: "ModelTape 即将发布清单",
    sourceUrl: "https://modeltape.com/upcoming",
  },
  {
    name: "Claude Fable Next（暂称）",
    maker: "Anthropic",
    status: "rumored",
    window: "预计 2027年1月（估计）",
    potential:
      "最值得盯的一个传闻：12 月中旬起有测试者发现，给 Claude Fable 5.2 的部分请求被路由到一个更新的、未公布的模型；Anthropic 12 月的论文里还提到一个未发布的内部「Model 7」，在其能力指数上高于所有已发布的 Claude。Fable 是现在第 2 名，它的新一代最有机会改写榜首。",
    watch: "Anthropic 既没确认这个模型，也没确认名字；两条线索是否同一件事也不确定。",
    forecast: "ModelTape 估计 ECI ≈176（172–179），约第 2 名水平",
    sourceName: "ModelTape 即将发布清单",
    sourceUrl: "https://modeltape.com/upcoming",
  },
  {
    name: "Gemini 4 Krypton",
    maker: "Google",
    status: "rumored",
    window: "预计 2027年1月底（估计）",
    potential:
      "名字从 11 月 9 日起流传，称是比 Gemini 4 Carbon 更强的内部版本；它也出现在一个 Google 相关开发者的 VS Code 扩展源码里，和另一个未知名字 Cobalt 一起排在 Pro 档旁边。Google 现在最高是 Neon 第 5 名，Krypton 若属实是补上旗舰位的一步。",
    watch: "Google 什么都没确认；代码里的名字也可能是占位符，或永远不发布的型号。",
    forecast: "ModelTape 估计 ECI ≈175（171–178），约第 3 名水平",
    sourceName: "ModelTape 即将发布清单",
    sourceUrl: "https://modeltape.com/upcoming",
  },
  {
    name: "GPT-6.3 Sol",
    maker: "OpenAI",
    status: "rumored",
    window: "预计 2027年2月中（估计）",
    potential:
      "据称是 GPT-6.3 Astra 的便宜版兄弟，传闻说圣诞前发布（已没赶上）。Sol 档一向是「接近旗舰、价格低得多」的日常主力，如果它带着 Astra 的音视频理解降价，实际影响可能比再出一个旗舰还大。",
    watch: "OpenAI 没确认模型也没确认名字；估计分以受邀制的 GPT-Ada 为基数推算，看看就好。",
    forecast: "ModelTape 估计 ECI ≈178（174–183），约第 1 名水平（估计口径特殊）",
    sourceName: "ModelTape 即将发布清单",
    sourceUrl: "https://modeltape.com/upcoming",
  },
  {
    name: "Nemotron 4 Super",
    maker: "NVIDIA",
    status: "announced",
    window: "2027年初",
    potential:
      "开源路线里最有分量的一个：英伟达 12 月 1 日宣布的新一代开源多模态系列首款，专为长时间运行的 Agent 任务和编程，官方称编程/数学/多语言吞吐最高提升 5 倍。由 Nemotron 联盟（Mistral、Perplexity 等）共同开发，之后还有 Ultra 和 Lightning。",
    watch: "没公布参数量、跑分和许可证；「5 倍」是英伟达自己的说法。",
    forecast: null,
    sourceName: "Nemotron 4 Super 发布报道",
    sourceUrl:
      "https://nerdnews.club/en/article/nvidia-nemotron-4-super-open-model-early-2027-5x-throughput",
  },
  {
    name: "Atlas 世界模型",
    maker: "World Labs（李飞飞）· AMD",
    status: "announced",
    window: "2027年初开源",
    potential:
      "和上面几个不一样，它是世界模型：140 亿参数，能根据文字、图片或视频生成三维世界，也能用少量图片重建真实场景，从不同角度观察、甚至控制场景里的时间流动。12 月 9 日发了技术报告，计划 2027 年初公开代码和权重——对画画、做动画和场景的人，这是新形态。",
    watch: "效果来自其技术报告与报道，开源后才能验证；不是聊天大模型，不会进智能指数榜。",
    forecast: null,
    sourceName: "Atlas 开源计划报道",
    sourceUrl:
      "https://www.capitalfutures.com.tw/zh-tw/financial/breakingnewsarticle?contentid=c26120900088",
  },
];

const boardResponse = z.object({
  asOf: z.string(),
  sourceName: z.string(),
  sourceUrl: z.string(),
  methodology: z.string(),
  highlight: highlightSchema.nullable(),
  entries: z.array(
    entrySchema.extend({
      rank: z.number(),
      prevRank: z.number().nullable(),
    }),
  ),
});
type BoardResponse = z.infer<typeof boardResponse>;

// Researched snapshot date baked into INITIAL. Stored boards older than
// this get the researched snapshot inserted once (rank-change arrows then
// compare against the previous stored board); newer refreshed boards are
// never overwritten.
const RESEARCHED_AS_OF = "2026-12-22";

async function ensureSeeded(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const latestAsOf = async (board: "models" | "agents"): Promise<string | null> => {
    const rows = await db
      .select({ asOf: schema.boardSnapshots.asOf })
      .from(schema.boardSnapshots)
      .where(eq(schema.boardSnapshots.board, board))
      .orderBy(desc(schema.boardSnapshots.id))
      .limit(1);
    return rows[0]?.asOf ?? null;
  };
  const [modelsAsOf, agentsAsOf] = await Promise.all([
    latestAsOf("models"),
    latestAsOf("agents"),
  ]);
  // Researched snapshot replaces both boards together (so rank-change
  // arrows compare against the previous pair); a lone missing agents
  // board is reseeded on its own. Newer refreshed boards never move.
  const boards: Array<"models" | "agents"> =
    modelsAsOf === null || modelsAsOf < RESEARCHED_AS_OF
      ? ["models", "agents"]
      : agentsAsOf === null
        ? ["agents"]
        : [];
  if (boards.length === 0) return;
  await db.insert(schema.boardSnapshots).values(
    boards.map((board) => {
      const seed = INITIAL[board];
      return {
        board,
        payload: JSON.stringify(seed.payload),
        asOf: seed.asOf,
        sourceName: seed.sourceName,
        sourceUrl: seed.sourceUrl,
        methodology: seed.methodology,
      };
    }),
  );
}

async function loadBoard(ctx: Ctx, board: "models" | "agents"): Promise<BoardResponse> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.boardSnapshots)
    .where(eq(schema.boardSnapshots.board, board))
    .orderBy(desc(schema.boardSnapshots.id))
    .limit(2);
  const current = rows[0];
  if (!current) throw new Error(`missing snapshot for ${board}`);
  const payload = payloadSchema.parse(JSON.parse(current.payload));
  const prevPayload = rows[1] ? payloadSchema.parse(JSON.parse(rows[1].payload)) : null;
  const prevRankByName = new Map<string, number>();
  prevPayload?.entries.forEach((e, i) => prevRankByName.set(e.name.toLowerCase(), i + 1));
  return {
    asOf: current.asOf,
    sourceName: current.sourceName,
    sourceUrl: current.sourceUrl,
    methodology: current.methodology,
    highlight: presentHighlight(payload.highlight),
    entries: payload.entries.map((e, i) => ({
      ...presentEntry(e, board),
      rank: i + 1,
      prevRank: prevPayload ? (prevRankByName.get(e.name.toLowerCase()) ?? null) : i + 1,
    })),
  };
}

// Extraction carries only source facts; kind/group labels are added in code
// from the checked annotation table, never guessed by the model.
const extractedEntrySchema = z.object({
  name: z.string().min(1),
  maker: z.string().min(1),
  score: z.number(),
  note: z.string(),
  tag: z.string().nullable(),
  // Models board: reasoning effort of the chosen best config (max/xhigh/…),
  // used to pick the right column on the model's BenchLeader page when
  // parsing component results. Null on the agents board.
  config: z.string().nullable(),
  // What the entry is best at, only when the evidence states it (agents:
  // the source's "Good at"; models: launch/positioning material in the
  // release search). Checked labels in MODEL_STRENGTHS / AGENT_STRENGTHS
  // override these on read; null when the evidence does not support one.
  bestAt: z.string().nullable(),
  bestAtNote: z.string().nullable(),
  bestAtSourceName: z.string().nullable(),
  bestAtSourceUrl: z.string().nullable(),
});
type ExtractedEntry = z.infer<typeof extractedEntrySchema>;
type EnrichedModelEntry = ExtractedEntry & {
  components: ComponentScore[] | null;
  detailUrl: string | null;
};

const extractedBoard = z.object({
  asOf: z.string().describe("Data date of this board, YYYY-MM-DD, from the sources"),
  sourceName: z.string(),
  sourceUrl: z.string().describe("Copied exactly from a search result URL"),
  methodology: z.string().describe("One or two Chinese sentences explaining how this board is ranked"),
  entries: z.array(extractedEntrySchema).length(10),
});
const extractionSchema = z.object({
  models: extractedBoard.extend({ highlight: highlightSchema.nullable() }),
  agents: extractedBoard,
});

function validateEntries(entries: ExtractedEntry[], board: string): void {
  const names = new Set(entries.map((e) => e.name.toLowerCase()));
  if (names.size !== entries.length) throw new Error(`${board}: duplicate names`);
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1];
    const cur = entries[i];
    if (prev && cur && cur.score > prev.score + 0.001) {
      throw new Error(`${board}: scores not in descending order`);
    }
  }
  const first = entries[0];
  const last = entries[entries.length - 1];
  if (!first || !last) throw new Error(`${board}: empty`);
  // Guards against padded extractions mixing other scales/sources.
  if (board === "agents" && (first.score > 10 || last.score < 5.5)) {
    throw new Error("agents: scores out of expected range");
  }
  if (board === "models" && (first.score > 100 || first.score - last.score > 25)) {
    throw new Error("models: scores out of expected range");
  }
}

async function fetchPageHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; MuseRankings/1.0)" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`fetch ${url} failed: ${res.status}`);
  return res.text();
}

function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchPageText(url: string): Promise<string> {
  const text = htmlToText(await fetchPageHtml(url));
  if (text.length < 2000) throw new Error(`fetch ${url}: page text too short`);
  return text;
}

// The nine AA Intelligence Index component tests as named in BenchLeader's
// per-model benchmark tables (AA-run rows). Terminal-Bench prefers the 4.1
// row AA's current index uses; older models may only have 4.0.
const COMPONENT_ROWS: Array<{ key: string; names: string[]; min: number; max: number }> = [
  { key: "briefcase", names: ["AA-Briefcase v1.1"], min: 800, max: 2400 },
  { key: "automation", names: ["AutomationBench", "AutomationBench-AA"], min: 0, max: 100 },
  { key: "gdppdf", names: ["GDP.pdf (AA)"], min: 0, max: 100 },
  { key: "frontiercode", names: ["FrontierCode 2.0 (AA)", "FrontierCode-AA 2.0"], min: 0, max: 100 },
  { key: "terminalbench", names: ["Terminal-Bench 4.1 (AA)", "Terminal-Bench 4.0 (AA)"], min: 0, max: 100 },
  { key: "tbscience", names: ["Terminal-Bench-Science 0.1 (AA)", "Terminal-Bench-Science (AA)"], min: 0, max: 100 },
  { key: "frontierphysics", names: ["FrontierPhysics (AA)", "CritPt v2 hard subset (AA)"], min: 0, max: 100 },
  { key: "omniscience", names: ["AA-Omniscience v1.1"], min: 0, max: 100 },
  { key: "hle", names: ["HLE-Diamond (AA)"], min: 0, max: 100 },
];

// Deterministic parse of a BenchLeader model page: benchmark table rows,
// one column per reasoning effort; each score cell's title ends with the
// effort ("— max", "— max, default-fallback"). Returns only components
// actually found and in plausible range; null when none parse.
function parseComponents(html: string, effort: string): ComponentScore[] | null {
  const rowByName = new Map<string, string>();
  for (const chunk of html.split("<tr>").slice(1)) {
    const row = chunk.split("</tr>")[0] ?? "";
    const m = row.match(/<td><a href="\/benchmarks\/[^"]*"[^>]*>([^<]+)<\/a>/);
    const name = m?.[1]?.trim();
    if (name && !rowByName.has(name)) rowByName.set(name, row);
  }
  const found: ComponentScore[] = [];
  for (const def of COMPONENT_ROWS) {
    for (const name of def.names) {
      const row = rowByName.get(name);
      if (!row) continue;
      const cellRe =
        /<td class="r num" title="[^"]*— ([^"]*)"><span[^>]*>([^<]+)<\/span><span[^>]*>#(?:<!-- -->)?(\d+)<\/span><\/td>/g;
      let match: RegExpExecArray | null;
      let hit: ComponentScore | null = null;
      while ((match = cellRe.exec(row)) !== null) {
        const titleEffort = (match[1] ?? "").split(",")[0]?.trim().toLowerCase();
        if (titleEffort !== effort) continue;
        const score = Number.parseFloat((match[2] ?? "").replace("%", ""));
        const rank = Number.parseInt(match[3] ?? "", 10);
        if (
          Number.isFinite(score) &&
          score >= def.min &&
          score <= def.max &&
          rank >= 1 &&
          rank <= 2000
        ) {
          hit = { key: def.key, label: name.replace(/ \(AA\)$/, ""), score, rank };
        }
        break;
      }
      if (hit) {
        found.push(hit);
        break;
      }
    }
  }
  return found.length > 0 ? found : null;
}

function modelSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Attach component results + model-page URL to each extracted model entry.
// Only fetches model pages actually linked from the leaderboard; any
// failure leaves components null (detail shows 暂无分项数据） rather than
// failing the whole refresh.
async function enrichModelEntries(
  entries: ExtractedEntry[],
  leaderboardHtml: string,
): Promise<EnrichedModelEntry[]> {
  const knownSlugs = new Set(
    [...leaderboardHtml.matchAll(/href="\/models\/([^"#]+)(?:#[^"]*)?"/g)].map((m) => m[1]),
  );
  return Promise.all(
    entries.map(async (entry): Promise<EnrichedModelEntry> => {
      const slug = modelSlug(entry.name);
      if (!knownSlugs.has(slug)) return { ...entry, components: null, detailUrl: null };
      const effort = entry.config?.trim().toLowerCase().split(/\s+/)[0] ?? null;
      const detailUrl = `https://www.benchleader.com/models/${slug}${effort ? `#${effort}` : ""}`;
      if (!effort) return { ...entry, components: null, detailUrl };
      try {
        const html = await fetchPageHtml(`https://www.benchleader.com/models/${slug}`);
        return { ...entry, config: effort, components: parseComponents(html, effort), detailUrl };
      } catch {
        return { ...entry, config: effort, components: null, detailUrl };
      }
    }),
  );
}

type FreshBoards = {
  models: Omit<z.infer<typeof extractionSchema>["models"], "entries"> & {
    entries: EnrichedModelEntry[];
  };
  agents: z.infer<typeof extractionSchema>["agents"];
};

async function fetchFreshBoards(ctx: Ctx): Promise<FreshBoards> {
  const now = new Date();
  const monthYear = now.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "Asia/Shanghai" });
  const [modelsHtml, agentsPage, releaseSearch] = await Promise.all([
    fetchPageHtml("https://www.benchleader.com/benchmarks/aa_intelligence_index_v5"),
    fetchPageText("https://bestpersonalagents.com/"),
    ctx.tool.web_search(`newest flagship AI model release OpenAI Anthropic Google ${monthYear}`),
  ]);
  const modelsPage = htmlToText(modelsHtml);
  if (modelsPage.length < 2000) throw new Error("fetch benchleader leaderboard: page text too short");
  const releaseContent = releaseSearch.content;
  const releaseResults =
    releaseContent !== null &&
    typeof releaseContent === "object" &&
    !Array.isArray(releaseContent) &&
    Array.isArray(releaseContent.results)
      ? releaseContent.results
      : [];
  const releaseEvidence = releaseResults
    .slice(0, 6)
    .map((r) => {
      const item: Record<string, unknown> =
        r !== null && typeof r === "object" && !Array.isArray(r)
          ? (r as Record<string, unknown>)
          : {};
      const title = typeof item.title === "string" ? item.title : "";
      const url = typeof item.url === "string" ? item.url : "";
      const snippet = typeof item.snippet === "string" ? item.snippet : "";
      return `- ${title}\n  URL: ${url}\n  ${snippet}`;
    })
    .join("\n");
  const evidence = [
    `## Source page A (models board): https://www.benchleader.com/benchmarks/aa_intelligence_index_v5\n${modelsPage.slice(0, 24000)}`,
    `## Source page B (agents board): https://bestpersonalagents.com/\n${agentsPage.slice(0, 24000)}`,
    `## Newest flagship releases (search)\n${releaseEvidence}`,
  ].join("\n\n");

  const today = now.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
  const extracted = await ctx.inference.complete(
    `Today is ${today}. From the evidence below, extract two top-10 AI rankings in Chinese. The rankings must be completely objective: copy each source's published order and scores exactly, with no subjective adjustment, no recommendation, no personal or club framing, and no first-person commentary.

Board 1 "models" (所有 AI): rank AI models by the Artificial Analysis Intelligence Index as reported in the evidence. Dedupe by model — each distinct model appears once, at its best reasoning config's score; different effort levels of the same model (max/xhigh/high/persistent) must not take separate slots. Exactly 10 distinct models, scores descending, ties in source order. maker is the company only. note is a short factual Chinese gloss based only on the evidence (no superlatives or opinions). tag is "NEW" only for a model released within the last 14 days, otherwise null. config is the reasoning effort of that best config exactly as shown in the evidence (e.g. "max", "xhigh", "high", "persistent").
Highlight: if a flagship model was released within the last 14 days, write a neutral highlight card (Chinese title with release date, body stating what it is and where it ranks, source name and URL copied exactly from the evidence); otherwise null.

Board 2 "agents" (Agent AI): copy the published personal-agents ranking in the evidence exactly — the top 10 in published order with their published scores out of 10, including ties in source order. maker is the company only. note is a short factual Chinese gloss from the evidence (form and capabilities, no opinions). tag is null unless the evidence says it just launched. config is null.

Best-at labels (both boards): bestAt is a short Chinese label for what the entry is best at, bestAtNote one or two Chinese sentences explaining it with the claim attributed to its source. For agents, take it from Source page B's "Good at" assessment for that agent, with bestAtSourceName "Best Personal Agents 的 Good at" and bestAtSourceUrl exactly https://bestpersonalagents.com/ . For models, only fill it when the release-search evidence states a positioning or capability (which may be outside the intelligence index, e.g. video/3D creation), copying that source's name and URL exactly; otherwise all four bestAt fields are null. Never invent a strength, and never let it affect order or scores.

Rules: the models board comes only from Source page A and the agents board only from Source page B — never mix in entries or scores from the release search or any other ranking, and never convert scores between scales. Use only facts present in the evidence; never invent a model, agent, score, or URL. models.sourceUrl is exactly https://www.benchleader.com/benchmarks/aa_intelligence_index_v5 and agents.sourceUrl is exactly https://bestpersonalagents.com/ . The highlight sourceUrl must be copied character-for-character from the release search results. Each methodology must state the source's scoring basis and that scores and order are presented as published without subjective adjustment.

Evidence:
${evidence}`,
    { schema: extractionSchema, timeout_secs: 180 },
  );

  validateEntries(extracted.models.entries, "models");
  validateEntries(extracted.agents.entries, "agents");
  const enriched = await enrichModelEntries(extracted.models.entries, modelsHtml);
  return {
    models: { ...extracted.models, entries: enriched },
    agents: extracted.agents,
  };
}

export const Actions = {
  getRankings: defineAction({
    description:
      "Returns both objective AI top-10 boards （所有 AI models and Agent AI) exactly as published by their sources — scores, sources, as-of dates, rank changes, each entry's sourced best-at strength (which may sit outside the board's metrics), each model's nine component test results （知识工作/编程/科学/通识） for its best reasoning config, and each agent's form and Pachat group-join status — plus the 马上推出 watchlist of upcoming flagship models picked for potential (announced vs rumored labeled, with expected windows and sources).",
    request: z.object({}),
    response: z.object({
      models: boardResponse,
      agents: boardResponse,
      upcoming: z.object({
        asOf: z.string(),
        entries: z.array(upcomingEntrySchema),
      }),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const [models, agents, status] = await Promise.all([
        loadBoard(ctx, "models"),
        loadBoard(ctx, "agents"),
        refreshStatus(ctx, REFRESH_KEY),
      ]);
      return {
        models,
        agents,
        upcoming: { asOf: UPCOMING_AS_OF, entries: UPCOMING },
        status,
      };
    },
  }),

  refreshRankings: defineAction({
    description:
      "Re-searches the web for the latest AI model and personal-agent rankings and replaces both top-10 boards; on failure the stored boards stay and the error is recorded.",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx) {
      await ensureSeeded(ctx);
      const db = ctx.db<typeof schema>();
      const status = await refreshData(ctx, REFRESH_KEY, {
        label: "AI 排名",
        timeoutMs: 300_000,
        fetch: () => fetchFreshBoards(ctx),
        save: async (fresh) => {
          const rows: Array<typeof schema.boardSnapshots.$inferInsert> = [
            {
              board: "models",
              payload: JSON.stringify({
                entries: fresh.models.entries.map((e) => ({
                  ...e,
                  kind: null,
                  groupStatus: null,
                  groupNote: null,
                })),
                highlight: fresh.models.highlight,
              } satisfies Payload),
              asOf: fresh.models.asOf,
              sourceName: fresh.models.sourceName,
              sourceUrl: fresh.models.sourceUrl,
              methodology: fresh.models.methodology,
            },
            {
              board: "agents",
              payload: JSON.stringify({
                entries: fresh.agents.entries.map((e) =>
                  annotateAgentEntry({
                    ...e,
                    kind: null,
                    groupStatus: null,
                    groupNote: null,
                    config: null,
                    components: null,
                    detailUrl: null,
                    weakness: null,
                    weaknessNote: null,
                    weaknessSourceName: null,
                    weaknessSourceUrl: null,
                    subScores: null,
                  }),
                ),
                highlight: null,
              } satisfies Payload),
              asOf: fresh.agents.asOf,
              sourceName: fresh.agents.sourceName,
              sourceUrl: fresh.agents.sourceUrl,
              methodology: fresh.agents.methodology,
            },
          ];
          await db.insert(schema.boardSnapshots).values(rows);
          // Keep only the newest 4 snapshots per board.
          for (const board of ["models", "agents"] as const) {
            const all = await db
              .select({ id: schema.boardSnapshots.id })
              .from(schema.boardSnapshots)
              .where(eq(schema.boardSnapshots.board, board))
              .orderBy(desc(schema.boardSnapshots.id));
            const keep = all.slice(0, 4).map((row) => row.id);
            if (all.length > keep.length) {
              await db
                .delete(schema.boardSnapshots)
                .where(
                  and(
                    eq(schema.boardSnapshots.board, board),
                    notInArray(schema.boardSnapshots.id, keep),
                  ),
                );
            }
          }
        },
      });
      ctx.invalidateQueries();
      return { status };
    },
  }),
} satisfies ActionsModule;
