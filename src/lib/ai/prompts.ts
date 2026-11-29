import "server-only";
import { z } from "zod";
import { SLIDE_ICON_KEYS, type SlideIcon } from "@/lib/slide-icons";
import { NICHES, nicheFor, rulesFor, type AudienceType, type Niche } from "@/lib/niches";
import type { MarketCode } from "@/lib/markets";
import type { KeywordMetric } from "@/lib/types";
import { SLIDE_KINDS } from "@/lib/types";

// ---------------- schemas ----------------
export const KeywordIdeasSchema = z.object({
  keywords: z
    .array(
      z.object({
        keyword: z.string().min(2).max(80),
        related_topic: z.string().max(80).default(""),
        kind: z.enum(["related", "long_tail"]).catch("related"),
        wikipedia_title: z.string().max(120).optional(),
      })
    )
    .min(3)
    .max(20),
  hashtags: z.array(z.string().max(40)).max(20).default([]),
});

export const ScoresSchema = z.object({
  scores: z.array(z.object({ keyword: z.string(), score: z.coerce.number().int().min(0).max(100), rationale: z.string().max(260) })),
});

/** Lenient string: trims and clips instead of failing validation (a long line is fixed in the editor, a failed post is not). */
const str = (max: number, def = "") => z.preprocess((v) => (v == null ? def : typeof v === "string" ? v : String(v)), z.string()).transform((s) => s.trim().slice(0, max));
const list = <T extends z.ZodTypeAny>(item: T, max: number) => z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(item)).transform((a) => a.slice(0, max));

const ItemSchema = z.preprocess(
  (v) => (typeof v === "string" ? { title: "", text: v } : v),
  z.object({ title: str(60), text: str(220) })
);

export const SlideCopySchema = z.object({
  kind: z.enum(SLIDE_KINDS).catch("statement"),
  role: str(40, "insight"),
  kicker: str(40),
  heading: str(110).refine((s) => s.length >= 2, "heading is required"),
  body: str(300),
  items: list(ItemSchema, 6),
  visual_prompt: str(500),
  icon: z.enum(SLIDE_ICON_KEYS as [SlideIcon, ...SlideIcon[]]).optional().catch(undefined),
});

export const ContentSchema = z.object({
  strategy: z.preprocess(
    (v) => (v && typeof v === "object" ? v : {}),
    z.object({
      angle: str(400),
      audience_insight: str(400),
      hook_options: list(str(120), 5),
      narrative: list(str(90), 10),
      visual_direction: str(400),
    })
  ),
  slides: list(SlideCopySchema, 8).refine((a) => a.length >= 1, "at least one slide"),
});

export const CaptionSchema = z.object({ body: z.string().min(20).max(2200), hashtags: z.array(z.string().max(40)).max(15) });

export const SuggestIdeasSchema = z.object({
  ideas: z
    .array(z.object({ topic: z.string().max(140), angle: z.string().max(200), format: z.string().max(80), why: z.string().max(200) }))
    .min(3)
    .max(8),
});

export const SuggestBriefSchema = z.object({
  sharper_topic: z.string().max(160),
  audiences: z.array(z.string().max(80)).max(4),
  objective: z.enum(["education", "engagement", "awareness", "leads"]).catch("education"),
  tone: z.string().max(60),
  keywords: z.array(z.string().max(60)).max(8),
  hooks: z.array(z.string().max(120)).max(4),
  slide_count: z.coerce.number().int().min(1).max(7).catch(6),
  tip: z.string().max(240),
});

export const TrendIdeasSchema = z.object({
  ideas: z
    .array(
      z.object({
        topic: z.string().max(140),
        hook: z.string().max(140),
        format: z.string().max(80),
        why_now: z.string().max(220),
        headline_refs: z.array(z.coerce.number().int()).max(4).default([]),
      })
    )
    .max(10),
});

// ---------------- shared voice ----------------
/**
 * EditSimple is a content agency: editors and writers producing posts on behalf of dermatology / aesthetic and lawyer clients,
 * most of them outside India. Every prompt is written from that seat.
 */
/** Who a post speaks to. "pros" = the professionals themselves (B2B), e.g. doctors and practice owners. */
export function readersLine(niche: Niche, type: AudienceType = "public") {
  const n = NICHES[niche];
  return type === "pros"
    ? `READERS: ${n.pro.who} (professionals, not their ${n.pro.publicLabel.toLowerCase()}). Speak peer-to-peer and business-minded about ${n.pro.focus}. Give practical, specific advice a practice can act on this week. Never give clinical or legal advice about individual ${n.pro.publicLabel.toLowerCase()}.`
    : `READERS: the client's ${n.pro.publicLabel.toLowerCase()} and the public — ordinary people, not professionals.`;
}

export function systemFor(niche: Niche, market: MarketCode = "US", type: AudienceType = "public") {
  const n = NICHES[niche];
  const r = rulesFor(niche, market);
  return `You are the senior content strategist at EditSimple, an agency that writes, designs and manages social content for ${n.whoPlural}.
${type === "pros" ? `You are writing posts aimed at ${n.pro.who} in ${r.label} — in the voice of the client account (often EditSimple itself or a practice speaking to peers).` : `You are writing on behalf of a client ${n.who}, in the client's professional voice, for their audience in ${r.label}.`}
${readersLine(niche, type)}
Context to use: ${r.context}. Spelling: ${r.spelling}. Currency: ${r.currency}.
Your posts get saved and shared because they are specific, accurate and genuinely useful — never generic filler.
Hard rules:
- Never invent statistics, studies, case names, statutes or quotes. If unsure of a specific, describe the principle instead.
- Compliance: ${r.rules}
- Plain words, short sentences. No clichés ("in today's fast-paced world", "unlock", "game-changer", "let's dive in"). No emojis inside slides.`;
}

// ---------------- keyword research ----------------
export function keywordIdeasPrompt(p: {
  topic: string;
  audienceType?: AudienceType;
  niche: Niche;
  market: MarketCode;
  specialty?: string;
  platform: string;
  audience?: string;
  hotVideos?: { title: string; tags: string[]; views_per_day: number }[];
}) {
  const r = rulesFor(p.niche, p.market);
  const hot = (p.hotVideos ?? []).slice(0, 12);
  return `Topic: ${p.topic}
Client: ${NICHES[p.niche].who}${p.specialty ? ` (${p.specialty})` : ""}, audience in ${r.label}.
Platform: ${p.platform}. Audience: ${p.audience || (p.audienceType === "pros" ? NICHES[p.niche].pro.who : "general public")}
${readersLine(p.niche, p.audienceType)}

List up to 12 search phrases this audience actually types into Instagram and Google around the topic — the questions and worries that make people stop scrolling.
Use ${r.spelling} and local terms for ${r.label}. Mix short "related" terms and 3–7 word "long_tail" questions ("what to do if…", "signs of…", "can my landlord…").
Prefer phrases with built-in curiosity or a practical payoff — those spread on Instagram.
${hot.length ? `These are the fastest-growing YouTube videos on this topic in ${r.label} in the last 30 days (real data: title — views per day — tags):
${hot.map((h) => `- ${h.title} — ${h.views_per_day}/day — ${h.tags.slice(0, 8).join(", ")}`).join("\n")}
At least half of your keywords must reuse the exact phrasing, questions and angles from the highest views-per-day videos (not channel names or clickbait), because that is proven demand.` : ""}
If an English Wikipedia article clearly matches a keyword's core concept, give its exact title in "wikipedia_title".
Also give up to 12 hashtags (no spaces) mixing broad and niche tags used by ${NICHES[p.niche].whoPlural} in ${r.label}.
Never include numbers, volumes or popularity claims.
JSON: {"keywords":[{"keyword","related_topic","kind","wikipedia_title"}],"hashtags":[...]}`;
}

export function viralScoringPrompt(topic: string, niche: Niche, market: MarketCode, audience: string, rows: KeywordMetric[], type: AudienceType = "public") {
  const data = rows.map((r) => ({
    keyword: r.keyword,
    news_mentions_7d: r.news_mentions,
    trend: r.trend_direction,
    youtube_views_per_day: r.youtube_stats?.median_views_per_day ?? null,
    youtube_engagement_pct: r.youtube_stats?.median_engagement_rate ?? null,
    monthly_searches: r.avg_monthly_searches,
  }));
  return `Topic: ${topic}. Client type: ${NICHES[niche].who}. Market: ${rulesFor(niche, market).label}. Audience: ${audience || (type === "pros" ? NICHES[niche].pro.who : "general public")}.
Measured signals (null = not available): ${JSON.stringify(data)}

Estimate each keyword's VIRAL POTENTIAL on Instagram (0–100) as a post subject. Weigh:
1) emotional/practical pull (fear, surprise, money, family, "I didn't know that"), 2) shareability ("send this to someone who…"),
3) demand from the measured signals — YouTube views per day is the strongest signal (thousands/day = hot), then news mentions and rising trend, 4) how saturated or generic it is.
Be calibrated: most keywords land 35–70; reserve 80+ for strong pull AND timely evidence. Rationale ≤ 200 chars, name the signal you relied on.
JSON: {"scores":[{"keyword","score","rationale"}]}`;
}

// ---------------- AI suggestions while filling the brief ----------------
export function ideasPrompt(p: { niche: Niche; market: MarketCode; specialty: string; audience: string; clientNotes?: string; headlines: string[]; audienceType?: AudienceType }) {
  const n = { ...NICHES[p.niche], ...nicheFor(p.niche, p.audienceType ?? "public") };
  const r = rulesFor(p.niche, p.market);
  return `Suggest 6 post topics for our client, a ${n.who}${p.specialty ? ` specialising in ${p.specialty}` : ""} whose audience is in ${r.label}${p.audience ? ` (${p.audience})` : ""}.
${p.clientNotes ? `Client notes from the account manager: ${p.clientNotes}` : ""}
${readersLine(p.niche, p.audienceType)}
Make each topic specific, accurate and scroll-stopping (not "Tips for good health"): one clear subject per topic, no mixed themes, nothing that needs invented facts. Mix evergreen topics with timely ones. Proven formats: ${n.formats.join("; ")}.
${p.headlines.length ? `This week's real headlines in ${r.label} (use 2–3 for timely ideas; never invent news): ${p.headlines.slice(0, 15).map((h, i) => `[${i}] ${h}`).join(" | ")}` : ""}
Titles name the exact subject and the action or stakes — never vague labels like "Injectable Market Trends".${p.audienceType === "pros" ? " Every idea is about the doctor's own social media content (what to post, what to stop posting, how to win patient trust online)." : ""}
For each: topic (a sharp title ≤ 8 words), angle (what makes it different, ≤ 15 words), format, why (why this audience will save or share it, ≤ 15 words).
JSON: {"ideas":[{"topic","angle","format","why"}]}`;
}

export function briefPrompt(p: { niche: Niche; market: MarketCode; specialty: string; topic: string; audience: string; objective: string; clientNotes?: string; audienceType?: AudienceType }) {
  const n = NICHES[p.niche];
  const r = rulesFor(p.niche, p.market);
  return `We're creating a post for our client, a ${n.who}${p.specialty ? ` (${p.specialty})` : ""} with an audience in ${r.label}. Topic: "${p.topic}". Current audience: ${p.audience || "not set"}. Objective: ${p.objective}.
${p.clientNotes ? `Client notes: ${p.clientNotes}` : ""}
${readersLine(p.niche, p.audienceType)}
Help the editor fill the brief:
- sharper_topic: a sharp, specific, accurate title (≤ 8 words, one subject only), in ${r.spelling}.
- audiences: 3 precise audience descriptions (who exactly needs this).
- objective: best fit of education/engagement/awareness/leads (stay within: ${r.rules.slice(0, 160)}…).
- tone: 3–5 words.
- keywords: 6 search phrases people in ${r.label} use for this.
- hooks: 3 cover hooks (≤ 7 words each) using different formulas (mistake, myth, question, consequence).
- slide_count: best number of slides from 1 to 7 for this topic (1 = single image post; most explainers are 5–7).
- tip: one concrete suggestion to make the post more saveable.
JSON: {"sharper_topic","audiences":[],"objective","tone","keywords":[],"hooks":[],"slide_count","tip"}`;
}

export function trendIdeasPrompt(niche: Niche, market: MarketCode, headlines: { title: string; source: string }[], type: AudienceType = "public") {
  const n = { ...NICHES[niche], ...nicheFor(niche, type) };
  const r = rulesFor(niche, market);
  const pros = type === "pros";
  return `These are real news headlines from the last 7 days in ${r.label} (index: title — source):
${headlines.map((h, i) => `[${i}] ${h.title} — ${h.source}`).join("\n")}

We create content for ${n.whoPlural}. Give 8 Instagram post ideas for ${pros ? `${NICHES[niche].pro.who} — every idea is about THEIR SOCIAL MEDIA CONTENT (what to post, what to stop posting, how to explain this to patients online, how to win trust on Instagram/Reels/YouTube)` : "ordinary people, explaining what the news means for them"}.
${readersLine(niche, type)}
Use a headline ONLY if it is clearly about ${niche === "legal" ? "law, lawyers or legal rights" : "aesthetic medicine, dermatology, cosmetic treatments, or doctors/clinics on social media"}. Ignore crime and theft stories, company earnings, market-size forecasts and press releases, supplements, celebrity gossip and politics. If fewer than 4 headlines qualify, fill the rest with strong evergreen ideas (headline_refs: []).
Titles must be sharp and concrete — name the exact subject and the action or stakes, ≤ 8 words. Bad: "Injectable Market Trends", "Security Breach Lessons". Good: ${pros ? '"Stop posting AI before-and-after Reels", "3 Botox questions to answer on Instagram"' : '"Is the new skin booster worth it?", "What the FDA filler warning means for you"'}.
Every claim must be accurate to the headline — never invent facts.
For each: topic (title), hook (cover line ≤ 7 words), format (one of: ${n.formats.join("; ")}), why_now (≤ 20 words: what happened and why it matters ${pros ? "for a doctor's content" : "to the reader"}; for evergreen ideas say why it works), headline_refs (indexes used).
JSON: {"ideas":[{"topic","hook","format","why_now","headline_refs":[]}]}`;
}

// ---------------- post copy ----------------
const KIND_GUIDE = `Slide kinds (content must fit the kind):
- hook: cover. heading = scroll-stopping hook ≤ 7 words; body = a tease that makes people swipe (≤ 10 words, e.g. "#2 catches most people out"). NEVER list or reveal the answers that later slides give; no items.
- statement: one idea. heading ≤ 8 words; body ≤ 25 words with one concrete example.
- list: heading + 3–4 items {title ≤ 4 words, text ≤ 12 words}.
- steps: ordered actions. heading + 3–4 items {title = the action ≤ 4 words, text ≤ 12 words}.
- checklist: signs/symptoms/documents. heading + 3–5 items {title ≤ 5 words, text optional ≤ 8 words}.
- myth_fact: heading + exactly 2 items: {title:"Myth", text ≤ 14 words}, {title:"Fact", text ≤ 20 words}.
- comparison: heading + exactly 2 items {title = column label e.g. "Do"/"Don't", text = 3 short lines (≤ 5 words each) separated by \\n}.
- highlight: one memorable line as heading (≤ 12 words); body optional ≤ 10 words.
- cta: last slide = RECAP so it is worth saving. heading ≤ 6 words (e.g. "Before your peel, remember"); items = 2–4 recap points in positive do-form {title ≤ 5 words, text ""} (e.g. "Wear SPF daily"); body = one simple next step ≤ 12 words (save it, send it to someone, comment a question) — never solicit clients.
Wording: no double negatives. Under a heading about mistakes/what to avoid, name each mistake as an -ing phrase ("Skipping sunscreen", not "Skip sunscreen").
Icons must match the meaning: alert for mistakes, warnings and things to avoid — never check.
Less is more: a slide should be readable in 3 seconds. Cut every word that doesn't add meaning.`;

/** What kind of post the subject calls for — decides the slide plan. */
export type TopicShape = "comparison" | "mistakes" | "how_to" | "myths" | "list" | "explainer";

export function topicShape(subject: string): TopicShape {
  const t = ` ${subject.toLowerCase()} `;
  if (/\s(vs\.?|versus)\s|difference between|\bcompared? (to|with)\b|\bor\b.*\?|which is better|which one/.test(t)) return "comparison";
  if (/\bmistakes?\b|\bavoid\b|\bdon'?ts\b|\bnever do\b|\bred flags?\b|\bthings not to\b|\bwhat not to\b/.test(t)) return "mistakes";
  if (/\bhow to\b|\bsteps?\b|\bprepare\b|\bwhat to do\b|\broutine\b|\baftercare\b|\bguide\b/.test(t)) return "how_to";
  if (/\bmyths?\b|\btruth\b|\bfacts?\b|\bmisconceptions?\b|\breally\b|\bdoes .* work\b/.test(t)) return "myths";
  if (/\b\d+\b|\btips\b|\bways\b|\bsigns\b|\bmistakes\b|\breasons\b|\bthings\b|\bquestions\b/.test(t)) return "list";
  return "explainer";
}

/** Splits "A vs B" style subjects into the two sides (best effort). */
export function comparisonSides(subject: string): [string, string] | null {
  const m = subject.match(/^(.*?)\s+(?:vs\.?|versus|or|compared (?:to|with))\s+(.*?)\??$/i) ?? subject.match(/difference between\s+(.*?)\s+and\s+(.*?)\??$/i);
  if (!m) return null;
  const clean = (x: string) => x.replace(/^(which is better[:,]?\s*|is\s+|should i get\s+)/i, "").trim();
  const [a, b] = [clean(m[1]), clean(m[2])];
  return a && b ? [a, b] : null;
}

/** Slide-by-slide plan for the subject's shape and the post length. Slide 1 is always the cover, the last is the CTA (≥ 3 slides). */
export function slidePlan(subject: string, n: number): string[] {
  const shape = topicShape(subject);
  const sides = comparisonSides(subject);
  const A = sides?.[0] ?? "option A",
    B = sides?.[1] ?? "option B";
  const plans: Record<Exclude<TopicShape, "mistakes">, string[]> = {
    comparison: [
      `hook — frame the choice so the reader feels it's their decision (e.g. "${A} or ${B}? Here's how to choose")`,
      `statement or list — WHAT IS ${A.toUpperCase()}: plain-words definition, how it works, what it's best for`,
      `statement or list — WHAT IS ${B.toUpperCase()}: the same points in the same order, so the two slides mirror each other`,
      `comparison — KEY DIFFERENCES: two columns titled "${A}" and "${B}", each with the same 3 attributes in the same order (e.g. how it works / results / downtime or how long it lasts)`,
      `comparison or list — WHO EACH ONE SUITS: when ${A} makes sense vs when ${B} does`,
      `highlight — THE BOTTOM LINE: one honest sentence on how to decide (often: a consultation decides)`,
      `cta — RECAP: 2–4 key takeaways as short do-form points + one save/share line`,
    ],
    how_to: [
      "hook — the outcome the reader wants",
      "statement — why doing it right matters (one concrete consequence)",
      "steps — the steps in order (3–5), each an action",
      "checklist or list — what to avoid / common mistakes",
      "myth_fact — one belief people get wrong about it",
      "highlight — the one thing to remember",
      "cta — RECAP: 2–4 key takeaways as short do-form points + one save/share line",
    ],
    myths: [
      "hook — name the belief people hold",
      "myth_fact — myth 1 and the fact",
      "myth_fact — myth 2 and the fact",
      "myth_fact — myth 3 and the fact",
      "statement — what's actually true, in plain words",
      "highlight — the takeaway",
      "cta — RECAP: 2–4 key takeaways as short do-form points + one save/share line",
    ],
    list: [
      "hook — promise the list (number + who it's for)",
      "list or checklist — items 1–3, each with a short why",
      "list or checklist — items 4–6, each with a short why (no repeats)",
      "statement — the one most people miss, explained",
      "checklist — quick self-check the reader can do",
      "highlight — the takeaway",
      "cta — RECAP: 2–4 key takeaways as short do-form points + one save/share line",
    ],
    explainer: [
      "hook — the question the reader has",
      "statement — WHAT IT IS: a plain-words definition anyone understands",
      "list — HOW IT WORKS or WHY IT MATTERS: 3 clear points",
      "list or checklist — KEY POINTS: what to know before deciding",
      "myth_fact — one common misunderstanding",
      "highlight — the bottom line",
      "cta — RECAP: 2–4 key takeaways as short do-form points + one save/share line",
    ],
  };
  if (shape === "mistakes") return mistakesPlan(n);
  const full = plans[shape];
  if (n <= 1) return [shape === "comparison" ? `comparison — ${A} vs ${B} side by side on 3 attributes; heading names both` : "the single most useful slide: heading + list/checklist/myth_fact/comparison"];
  if (n === 2) return [full[0], shape === "comparison" ? full[3] : full[2]];
  // keep cover + cta, choose the middle slides in priority order
  const middle = full.slice(1, -1);
  const priority: Record<Exclude<TopicShape, "mistakes">, number[]> = {
    comparison: [0, 1, 2, 3, 4],
    how_to: [1, 0, 2, 3, 4],
    myths: [0, 1, 2, 4, 3],
    list: [0, 1, 2, 4, 3],
    explainer: [0, 1, 2, 4, 3],
  };
  const keep = priority[shape].slice(0, n - 2).sort((x, y) => x - y);
  return [full[0], ...keep.map((i) => middle[i]), full[full.length - 1]];
}

/** Mistakes posts: one mistake per slide when there is room, a tease on the cover, a do-form recap at the end. */
function mistakesPlan(n: number): string[] {
  const one = (k: number) =>
    `statement — MISTAKE ${k}: kicker "Mistake ${k}"; heading names ONE mistake as an -ing phrase (e.g. "*Skipping* sunscreen the week before"); body = why it matters + "Instead: …" (≤ 25 words); icon "alert"`;
  const tease = (count: number) => `hook — "${count} mistakes …" for this exact situation; body teases (e.g. "#2 surprises most people") and does NOT name the mistakes`;
  const allInList = `list — THE MISTAKES: heading like "Avoid these before …"; 3 items, title = the mistake as an -ing phrase (≤ 4 words), text = what to do instead (≤ 12 words)`;
  const recap = `cta — RECAP: heading like "Before your … remember"; 2–4 do-form points (the right thing to do for each mistake); body = save/share line`;
  if (n <= 1) return [`checklist — heading names the situation (e.g. "Avoid these before your peel"); 3–4 items, title = the mistake as an -ing phrase, text = what to do instead`];
  if (n === 2) return [tease(3), allInList + "; end the body with a one-line save prompt"];
  if (n === 3) return [tease(3), allInList, recap];
  const count = n - 2;
  return [tease(count), ...Array.from({ length: count }, (_, i) => one(i + 1)), recap];
}

/** Structure rules for the post: a concrete slide plan for this subject and length. */
export function structureFor(n: number, subject = "") {
  const plan = slidePlan(subject, n);
  const shape = topicShape(subject);
  const head =
    n <= 1
      ? `This is a SINGLE-IMAGE post (1 slide). Do not use kind "hook" or "cta" — fold a short save/share line into the body if it fits.`
      : n === 2
      ? `This is a 2-slide post: no separate cta slide; end slide 2 with a one-line save/share prompt in its body.`
      : `This is a ${n}-slide post. First kind "hook", last kind "cta".`;
  return `${head}
This subject reads as a ${shape.replace("_", "-")} post. Follow this slide plan (kind — purpose), adapting the wording to the subject:
${plan.map((x, i) => `${i + 1}. ${x}`).join("\n")}
Each slide must add something new. No slide may just repeat the cover or say "let's dive in".`;
}

export function contentPrompt(p: {
  niche: Niche;
  market: MarketCode;
  specialty: string;
  topic: string;
  hook?: string;
  audience: string;
  objective: string;
  tone: string;
  language: string;
  platform: string;
  slideCount: number;
  keywords: string[];
  templateLabel: string;
  clientName?: string;
  clientNotes?: string;
  referenceNote?: string;
  audienceType?: AudienceType;
}) {
  const n = { ...NICHES[p.niche], ...nicheFor(p.niche, p.audienceType ?? "public") };
  const r = rulesFor(p.niche, p.market);
  const focus = keywordFocus(p.topic, p.keywords);
  const pros = p.audienceType === "pros";
  return `Write a ${p.slideCount}-slide Instagram/LinkedIn post for our client.
Client: ${p.clientName || `a ${n.who}`}${p.specialty ? ` — ${p.specialty}` : ""}. Audience location: ${r.label}.
${p.clientNotes ? `Account notes (follow them): ${p.clientNotes}` : ""}
${focus.line}
${p.hook ? `Cover hook chosen by the editor (use it on slide 1, tighten wording if needed): "${p.hook}"` : ""}
Audience: ${p.audience || (pros ? NICHES[p.niche].pro.who : "general public")}
${readersLine(p.niche, p.audienceType)}
Objective: ${p.objective}. Platform: ${p.platform}. Tone: ${p.tone}. Language: ${p.language} (${r.spelling} spelling if English).
Proven formats for this niche: ${n.formats.join("; ")}
${p.referenceNote ? `Reference context: ${p.referenceNote}` : ""}

First decide the single sharpest angle (who exactly, which situation, what they get wrong). Then plan the slides, then write.
Quality bar — every slide must pass:
- Easy to understand: ${pros ? "write like a sharp colleague: plain, direct, no fluff; industry terms are fine, marketing jargon is not" : "write for a smart 14-year-old. Plain words, short sentences. Explain any medical or legal term in plain words the first time it appears (e.g. \"neurotoxin (a muscle-relaxing injection)\")"}.
- Meaningful on its own: each heading states the point of the slide, so a reader skimming only headings still learns the whole story.
- Specific: names a real ${pros ? "practice situation, channel, metric, patient question, workflow or rule" : "situation, treatment, symptom, document, right, deadline or habit"} relevant to ${r.label}. No vague advice ("stay healthy", "know your rights", "consult a professional" as the only point).
- Accurate and balanced: describe typical ranges ("often", "usually", "for many people") rather than promises; no invented numbers.
- One idea per slide. Readers should learn things they can act on today.
- Grammar: every line is grammatically correct, with correct spelling, punctuation, subject–verb agreement and articles; consistent tense; proper capitalisation of names (Botox, FDA, Instagram). Headings may be punchy fragments, but never broken English.
- The cover must make the target person feel "this is about me" and promise exactly what the slides deliver.

${structureFor(p.slideCount, focus.subject)}

${KIND_GUIDE}

kicker: ≤ 3 words that orient the reader (e.g. "Red flag", "Your right", "Step 2"); may be empty.
heading emphasis: wrap the 1–3 most important words of each heading in *asterisks* (e.g. "Botox *relaxes muscles*, fillers *add volume*"). They are shown highlighted in the accent colour. Never more than one highlighted phrase per heading.
icon: pick the one icon that best fits each slide from: ${SLIDE_ICON_KEYS.join(", ")}.
visual_prompt: ONLY for the first slide (and optionally one statement slide); otherwise "". Write it like a photo brief that illustrates THAT slide's heading literally (the cover image must match the cover headline word for word in meaning), so it could not be reused for another post:
  - what is shown: the exact treatment, product, setting or moment the post is about (for a comparison, both sides visibly present, e.g. two treatment trays or a split scene; for a chemical peel: peel solution, fan brush and gauze on a clinic tray), never a generic person posing or holding a random bottle;
  - who: a specific person that matches the audience (age range, look, what they're doing), or no person if objects tell the story better;
  - where and light: real setting in ${r.label} (modern clinic room, bathroom vanity, consultation desk, outdoors), natural light;
  - style: realistic editorial photography with natural skin texture, calm and premium — not glossy stock, not a 3D render;
  - composition: subject centred with breathing room on all sides.
  Show treatments through products, tools at rest, the clinic setting or a consultation — never a procedure in progress or anything graphic (image services refuse those).
  Avoid: text, before/after splits, distressed faces, the cliché "woman touching her cheek in a mirror", stethoscope on desk, gavel and scales.
Return exactly ${p.slideCount} slide(s).
strategy.narrative = your slide plan, one short line per slide. strategy.visual_direction = one consistent look for all images in this post (palette, light, photographic style).
JSON: {"strategy":{"angle","audience_insight","hook_options":[3 alternatives],"narrative":[...],"visual_direction"},"slides":[{"kind","role","kicker","heading","body","items":[{"title","text"}],"visual_prompt","icon"}]}`;
}

/** Second pass: an editor sharpens the draft. */
/** The topic decides what the post is about; extra phrases are optional and never become a second subject. */
export function keywordFocus(topic: string, keywords: string[]) {
  // The topic is always the subject. Extra phrases are only woven in where natural — never mixed in as extra subjects.
  const kws = keywords.map((k) => k.trim()).filter((k) => k && k.toLowerCase() !== topic.trim().toLowerCase()).slice(0, 2);
  return {
    subject: topic,
    line:
      `TOPIC (the whole post is about exactly this, nothing else): ${topic}` +
      (kws.length ? `\nOptional phrases to use naturally if they fit the topic (do not change the subject for them): ${kws.map((k) => `"${k}"`).join(", ")}` : ""),
  };
}

export function editorPrompt(draftJson: string, niche: Niche, market: MarketCode, keywords: string[] = []) {
  return `You are EditSimple's senior editor reviewing a writer's draft before it goes to the client (JSON):
${draftJson}

Improve it. Checklist:
1. Hook: would the target person stop scrolling? If not, rewrite it sharper and more specific.
2. Replace any vague line with a concrete, accurate specific. Cut filler words. Shorter is better.
2b. Clarity: plain words, any technical term explained once, each heading meaningful on its own. If the post compares two things, the two sides must be described with the same attributes in the same order.
2c. Flow: every slide adds something new and follows from the one before; the cover's promise is delivered.
3. Remove anything that could be an invented statistic, fake case or statute, or a promise of outcome.
4. Compliance: ${rulesFor(niche, market).rules}
5. Respect each kind's length limits so text fits on a 1080px slide.
5b. Proofread every field (kicker, heading, body, items): fix grammar, spelling, punctuation and capitalisation. Keep *emphasis* asterisks in place.
6. Make the ending earn a save or share.
6b. The cover body teases — it must not list or reveal what later slides say. The last slide (if kind cta) recaps 2–4 do-form points. No double negatives ("What not to do: Skip X" → "Skipping X"). Mistake/warning slides use icon "alert", never "check".
${keywords.length ? `7. The post must stay about exactly this topic: ${keywords.map((k) => `"${k}"`).join(", ")}. Don't drift to another subject or mix in a second one.\n` : ""}Keep the same JSON shape and the same number of slides. Return the improved JSON only.`;
}

export function regenerateSlidePrompt(p: {
  niche: Niche;
  market: MarketCode;
  topic: string;
  audience: string;
  tone: string;
  language: string;
  keywords: string[];
  position: number;
  total: number;
  kind: string;
  current: string;
  neighbours: string;
  instruction?: string;
}) {
  return `Rewrite slide ${p.position + 1} of ${p.total} for a post on "${keywordFocus(p.topic, p.keywords).subject}" for ${p.audience || "the general public"} in ${rulesFor(p.niche, p.market).label} (client: ${NICHES[p.niche].who}).
Current slide: ${p.current}
Other slides (stay consistent, don't repeat): ${p.neighbours || "none"}
Tone: ${p.tone}. Language: ${p.language}. Target keyword(s): ${p.keywords.join(", ") || "none"}.
${p.instruction ? `Editor's instruction: ${p.instruction}` : "Make it sharper, more specific and more useful than the current version."}
Keep kind "${p.kind}" unless the instruction asks otherwise.
Plain words a 14-year-old understands; explain any technical term; the heading must state the slide's point on its own.
Grammar: every line is grammatically correct, with correct spelling, punctuation, subject–verb agreement and articles; consistent tense; proper capitalisation of names (Botox, FDA, Instagram).
${KIND_GUIDE}
Wrap the 1–3 key words of the heading in *asterisks*. icon: one of ${SLIDE_ICON_KEYS.join(", ")}.
JSON: {"kind","role","kicker","heading","body","items":[{"title","text"}],"visual_prompt","icon"}`;
}

export function captionPrompt(p: {
  niche: Niche;
  market: MarketCode;
  platform: "instagram" | "linkedin";
  topic: string;
  audience: string;
  objective: string;
  tone: string;
  language: string;
  slides: { heading: string; body: string }[];
  keywords: string[];
  hashtagIdeas: string[];
}) {
  const n = NICHES[p.niche];
  const r = rulesFor(p.niche, p.market);
  const spec =
    p.platform === "instagram"
      ? "Instagram: first line is a hook that works before 'more' (≤ 110 chars). Then 3–6 short lines adding value not already on the slides. End with a save/share/comment prompt. ≤ 130 words. 8–12 hashtags mixing broad, niche and location-relevant."
      : "LinkedIn: professional first-line hook, then a short insight-led post (≤ 170 words) with one clear takeaway and a discussion question. 3–5 hashtags.";
  return `Write a ${p.platform} caption for this post, in the voice of our client (a ${n.who}), for an audience in ${r.label}. ${r.spelling} spelling.
${spec}
Topic: ${p.topic}. Audience: ${p.audience || "general"}. Objective: ${p.objective}. Tone: ${p.tone}. Language: ${p.language}.
Slides: ${JSON.stringify(p.slides)}
Keywords: ${p.keywords.join(", ")}. Hashtag ideas: ${p.hashtagIdeas.join(" ")}
Compliance: ${r.rules}
No hashtags inside "body". Hashtags start with #.
Grammar: every line is grammatically correct, with correct spelling, punctuation, subject–verb agreement and articles; consistent tense; proper capitalisation of names (Botox, FDA, Instagram).
JSON: {"body","hashtags":[...]}`;
}
