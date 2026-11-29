"use client";
import { forwardRef, useLayoutEffect, useRef, useState } from "react";
import type { Design, Slide, SlideItem } from "@/lib/types";
import { FONTS, FONT_VARS, TEMPLATES, isDark } from "@/lib/themes";
import { assetUrlClient } from "@/lib/asset-url";
import { SLIDE_ICONS, defaultIcon, type SlideIcon } from "@/lib/slide-icons";

/** "Botox *relaxes muscles*" → parts with the starred phrase marked for emphasis. */
export function emphasisParts(text: string): { t: string; em: boolean }[] {
  const parts: { t: string; em: boolean }[] = [];
  const re = /\*([^*]+)\*/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ t: text.slice(last, m.index), em: false });
    parts.push({ t: m[1], em: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ t: text.slice(last), em: false });
  return parts.map((p) => ({ ...p, t: p.t.replace(/\*/g, "") })).filter((p) => p.t);
}
/** Heading text without emphasis markers (titles, alt text, captions). */
export const plainHeading = (t: string) => t.replace(/\*/g, "");

export type SlideSize = "1080x1350" | "1080x1080";
export const dims = (size: SlideSize) => {
  const [w, h] = size.split("x").map(Number);
  return { w, h };
};

export type CanvasSlide = Pick<Slide, "id" | "kicker" | "heading" | "body" | "layout" | "style" | "background_path" | "role"> & {
  kind?: Slide["kind"];
  items?: SlideItem[];
};

type Props = {
  slide: CanvasSlide;
  design: Design;
  size: SlideSize;
  index: number;
  total: number;
  bgUrl: string | null;
  logoUrl: string | null;
  disclaimer?: string;
  onFit?: (info: { id: string; scale: number; overflow: boolean }) => void;
};

const PAD = 96;
const MIN_FIT = 0.6;

/* ---------- tiny inline icons (render identically in exports) ---------- */
const Icon = ({ d, size = 34, color, stroke = 3.2 }: { d: string; size?: number; color: string; stroke?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d={d} />
  </svg>
);
const I = {
  check: "M5 12.5l4.2 4.2L19 7",
  cross: "M6 6l12 12M18 6L6 18",
  save: "M6 3h12v18l-6-4.5L6 21z",
  send: "M21 3L10 14M21 3l-7 18-4-7-7-4z",
  plus: "M12 5v14M5 12h14",
  arrow: "M5 12h14M13 6l6 6-6 6",
};

const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/**
 * One slide at native pixel size. Every glyph is DOM/CSS/SVG, and the same node is rasterised for export,
 * so downloads match the preview. Text auto-fits: sizes step down until the content box stops overflowing.
 */
export const SlideCanvas = forwardRef<HTMLDivElement, Props>(function SlideCanvas(
  { slide, design, size, index, total, bgUrl, logoUrl, disclaimer, onFit },
  ref
) {
  const { w, h } = dims(size);
  const P = PAD + (design.bgPath ? design.safeInset ?? 40 : 0);
  const brandBg = design.bgPath?.startsWith("blob:") ? design.bgPath : assetUrlClient(design.bgPath ?? null);
  const tpl = TEMPLATES[design.template] ?? TEMPLATES.studio;
  const look = tpl.look;
  const kind = slide.kind ?? (index === 0 ? "hook" : index === total - 1 ? "cta" : "statement");
  const items = slide.items ?? [];

  const bg = slide.style?.background ?? design.colors.background;
  const ink = slide.style?.text ?? design.colors.text;
  const accent = slide.style?.accent ?? design.colors.accent;
  const surface = design.colors.surface;
  const onAccent = isDark(accent) ? "#FFFFFF" : "#0F1115";
  const muted = alpha(ink, 0.68);
  const hair = alpha(ink, 0.16);
  const headMeta = FONTS[design.fontHeading] ?? FONTS.geist;
  const bodyMeta = FONTS[design.fontBody] ?? FONTS.geist;
  const headFont = FONT_VARS[design.fontHeading];
  const bodyFont = bodyMeta.headingOnly ? FONT_VARS.geist : FONT_VARS[design.fontBody];
  const headWeight = headMeta.fixedWeight ?? look.headingWeight;
  const headTracking = headMeta.tracking ?? look.tracking;
  const scale = slide.style?.headingScale ?? 1;

  const hasImg = !!bgUrl;
  const chalk = look.bg === "chalk";
  const paper = look.bg === "paper";
  const tweet = look.bg === "tweet";
  // "mistakes / avoid / don't" slides get ✕ markers and a warning icon, never a ✓
  const negative = /\b(mistakes?|avoid|don'?t|do not|never|not to|stop|red flags?|wrong|warning|dangers?)\b/i.test(`${slide.heading} ${slide.kicker ?? ""}`);
  const DANGER = "#E5484D";
  // Chalkboard: a numbered tip ("Tip 2", "Step 3", "2.") gets a round number badge instead of a kicker
  const tipNo = chalk ? (slide.kicker?.match(/(\d+)/)?.[1] ?? slide.heading.match(/^\s*(\d+)[.)]\s/)?.[1] ?? null) : null;
  const fullBleed = hasImg && (kind === "hook" || slide.layout === "center");
  const split = hasImg && !fullBleed && slide.layout === "split";
  const framed = hasImg && !fullBleed && !split;
  // the bottom-line slide keeps the same background as the rest of the post (no colour jump before the last slide)
  const highlightField = false as boolean;
  const fieldBg = highlightField ? accent : bg;
  const fieldInk = highlightField ? onAccent : fullBleed ? "#FFFFFF" : ink;
  const fieldMuted = highlightField ? alpha(onAccent, 0.8) : fullBleed ? "rgba(255,255,255,.82)" : muted;

  // ---------- auto-fit ----------
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const sig = JSON.stringify([slide.heading, slide.body, slide.kicker, items, kind, slide.layout, scale, slide.style?.bodyScale, slide.style?.icon, size, design.fontHeading, design.fontBody, design.template, hasImg]);
  useLayoutEffect(() => setFit(1), [sig]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const over = el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2;
    if (over && fit > MIN_FIT) setFit((f) => Math.round((f - 0.04) * 100) / 100);
    else onFit?.({ id: slide.id, scale: fit, overflow: over });
  }, [fit, sig, slide.id, onFit]);

  const len = slide.heading.length;
  const headSize = (() => {
    let base: number;
    if (kind === "hook") base = len <= 24 ? 136 : len <= 44 ? 116 : len <= 64 ? 98 : 86;
    else if (kind === "highlight") base = len <= 40 ? 104 : len <= 80 ? 86 : 72;
    else if (kind === "statement" || kind === "cta") base = len <= 30 ? 100 : len <= 60 ? 82 : 70;
    else base = len <= 36 ? 84 : len <= 60 ? 72 : 64;
    if (split) base *= 0.82;
    if (size === "1080x1080") base *= 0.9;
    if (tweet) base *= 0.8; // reads like post text, not a poster
    return base * scale * fit * (headMeta.scale ?? 1);
  })();
  const bodyScale = slide.style?.bodyScale ?? 1;
  const bodySize = 38 * fit * bodyScale;
  const itemTitle = 40 * fit * bodyScale;
  const itemText = 32 * fit * bodyScale;
  const gap = 30 * fit;

  // ---------- pieces ----------
  const kicker = slide.kicker ? (
    <div
      style={{
        alignSelf: kind === "highlight" ? "center" : "flex-start",
        fontFamily: bodyFont,
        fontSize: 26 * fit,
        fontWeight: 600,
        letterSpacing: "0.01em",
        color: fullBleed || highlightField ? fieldInk : accent,
        background: fullBleed ? alpha(accent, 0.95) : "transparent",
        ...(fullBleed ? { color: onAccent, padding: `${10 * fit}px ${22 * fit}px`, borderRadius: 999 } : {}),
        display: "inline-flex",
        alignItems: "center",
        gap: 12,
      }}
    >
      {!fullBleed && !highlightField && <span style={{ width: 28, height: 4, borderRadius: 4, background: accent, display: "inline-block" }} />}
      {slide.kicker}
    </div>
  ) : null;

  const centred = kind === "highlight" || (chalk && (kind === "statement" || kind === "cta"));
  const heading = (
    <div
      style={{
        fontFamily: headFont,
        fontSize: headSize,
        lineHeight: headMeta.lineHeight ?? 0.98,
        fontWeight: headWeight,
        letterSpacing: headTracking,
        color: chalk && kind !== "hook" && !fullBleed ? accent : fieldInk,
        textWrap: "balance" as never,
        overflowWrap: "break-word",
        textAlign: centred ? "center" : "left",
      }}
    >
      {emphasisParts(slide.heading.replace(/^\s*\d+[.)]\s+/, chalk && tipNo ? "" : "$&")).map((p, i, arr) =>
        chalk && p.em ? (
          <span
            key={i}
            style={
              kind === "hook" && i === arr.length - 1 && !fullBleed
                ? { background: accent, color: "#1E1C1B", padding: "0.02em 0.16em", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" as never, display: "inline", lineHeight: 1.18 }
                : { color: kind === "hook" ? accent : "#FFFFFF" }
            }
          >
            {p.t}
          </span>
        ) : p.em ? (
          <span
            key={i}
            style={
              paper && !fullBleed
                ? { background: `linear-gradient(100deg, transparent 2%, ${alpha("#FFD84A", 0.85)} 4%, ${alpha("#FFD84A", 0.75)} 94%, transparent 97%)`, backgroundSize: "100% 46%", backgroundPosition: "0 82%", backgroundRepeat: "no-repeat", padding: "0 0.06em", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" as never }
                : highlightField
                ? { textDecoration: "underline", textDecorationThickness: Math.max(4, headSize * 0.06), textUnderlineOffset: headSize * 0.12 }
                : fullBleed
                ? { background: accent, color: onAccent, padding: "0 0.14em", borderRadius: 6, boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" as never }
                : { color: accent, background: `linear-gradient(180deg, transparent 62%, ${alpha(accent, 0.18)} 62%)`, padding: "0 0.04em" }
            }
          >
            {p.t}
          </span>
        ) : (
          <span key={i}>{p.t}</span>
        )
      )}
    </div>
  );

  // ---------- slide icon ----------
  const pickedIcon = (slide.style?.icon as SlideIcon | undefined) && SLIDE_ICONS[slide.style!.icon as SlideIcon] ? (slide.style!.icon as SlideIcon) : null;
  const iconKey = (negative && (!pickedIcon || pickedIcon === "check") ? "alert" : pickedIcon ?? defaultIcon(kind, `${slide.heading} ${slide.kicker ?? ""}`)) as SlideIcon;
  const noIcon = slide.style?.icon === "none" || tweet;
  const showIconTile = !noIcon && !chalk && !fullBleed && !split && (kind === "statement" || kind === "highlight" || (kind === "hook" && !hasImg));
  const iconTile = showIconTile ? (
    <div
      style={{
        width: 104 * fit,
        height: 104 * fit,
        borderRadius: Math.min(32, look.radius + 8) * fit,
        display: "grid",
        placeItems: "center",
        alignSelf: kind === "highlight" ? "center" : "flex-start",
        background: highlightField ? alpha(onAccent, 0.16) : alpha(accent, 0.12),
        border: `2px solid ${highlightField ? alpha(onAccent, 0.3) : alpha(accent, 0.25)}`,
        flexShrink: 0,
      }}
    >
      <Icon d={SLIDE_ICONS[iconKey]} size={54 * fit} color={highlightField ? onAccent : accent} stroke={2.4} />
    </div>
  ) : null;
  const iconTileCta =
    !noIcon && !chalk && !fullBleed ? (
      <div style={{ width: 104 * fit, height: 104 * fit, borderRadius: Math.min(32, look.radius + 8) * fit, display: "grid", placeItems: "center", background: alpha(accent, 0.12), border: `2px solid ${alpha(accent, 0.25)}`, flexShrink: 0 }}>
        <Icon d={SLIDE_ICONS[pickedIcon ?? "heart"]} size={54 * fit} color={accent} stroke={2.4} />
      </div>
    ) : null;
  // small icon before the kicker on list-style slides
  const kickerIcon = !noIcon && !chalk && !showIconTile && !fullBleed && kind !== "cta" && kind !== "hook";
  const dashedRule = (
    <svg width={300 * fit} height={12} viewBox="0 0 300 12" style={{ alignSelf: centred ? "center" : "flex-start", flexShrink: 0 }}>
      <path d="M2 6 L298 6" stroke="#FFFFFF" strokeWidth={5} strokeDasharray="22 16" strokeLinecap="round" />
    </svg>
  );
  // badge + heading on one line, like a numbered tip
  const chalkHeading =
    chalk && tipNo ? (
      <div style={{ display: "flex", alignItems: "flex-start", gap: 18 * fit, justifyContent: centred ? "center" : "flex-start" }}>
        <div
          style={{
            width: 92 * fit,
            height: 92 * fit,
            borderRadius: 999,
            background: "#FFFFFF",
            color: "#1E1C1B",
            display: "grid",
            placeItems: "center",
            fontFamily: headFont,
            fontWeight: 800,
            fontSize: 46 * fit,
            flexShrink: 0,
            marginTop: headSize * 0.08,
          }}
        >
          {tipNo}.
        </div>
        {heading}
      </div>
    ) : null;
  const topRow = kickerIcon ? (
    <div style={{ display: "flex", alignItems: "center", gap: 18 * fit }}>
      <div style={{ width: 62 * fit, height: 62 * fit, borderRadius: 18 * fit, display: "grid", placeItems: "center", background: alpha(accent, 0.12), flexShrink: 0 }}>
        <Icon d={SLIDE_ICONS[iconKey]} size={34 * fit} color={accent} stroke={2.4} />
      </div>
      {kicker}
    </div>
  ) : (
    kicker
  );
  // statement body as a callout card, so the slide has a clear visual block
  const calloutBody =
    kind === "statement" && slide.body && !fullBleed && !chalk ? (
      <div
        style={{
          fontFamily: bodyFont,
          fontSize: bodySize,
          lineHeight: 1.45,
          color: ink,
          whiteSpace: "pre-line",
          maxWidth: 880,
          padding: `${28 * fit}px ${34 * fit}px`,
          borderLeft: `${8 * fit}px solid ${accent}`,
          background: look.cards === "glass" ? "rgba(255,255,255,.6)" : alpha(accent, 0.07),
          borderRadius: `0 ${Math.max(8, look.radius) * fit}px ${Math.max(8, look.radius) * fit}px 0`,
        }}
      >
        {slide.body}
      </div>
    ) : null;

  const body = slide.body ? (
    <div
      style={{
        fontFamily: bodyFont,
        fontSize: bodySize,
        lineHeight: 1.4,
        color: fieldMuted,
        maxWidth: 860,
        whiteSpace: "pre-line",
        textAlign: centred ? "center" : "left",
        alignSelf: centred ? "center" : undefined,
        ...(chalk ? { color: "#FFFFFF", fontWeight: 400, lineHeight: 1.5 } : {}),
      }}
    >
      {slide.body}
    </div>
  ) : null;

  const cardBase = (emph = false): React.CSSProperties => {
    const r = look.radius * Math.max(fit, 0.8);
    switch (look.cards) {
      case "filled":
        return { background: emph ? alpha(accent, 0.12) : surface, borderRadius: r, padding: `${26 * fit}px ${30 * fit}px` };
      case "glass":
        return { background: "rgba(255,255,255,.62)", border: "2px solid rgba(255,255,255,.85)", borderRadius: r, padding: `${26 * fit}px ${30 * fit}px`, boxShadow: `0 20px 50px -30px ${alpha(ink, 0.35)}` };
      case "outline":
        return { border: `2px solid ${emph ? accent : alpha(ink, 0.22)}`, borderRadius: r, padding: `${24 * fit}px ${28 * fit}px` };
      case "rule":
      default:
        return { borderTop: `2px solid ${emph ? accent : hair}`, padding: `${22 * fit}px 0 0` };
    }
  };

  const ItemText = ({ it, titleColor = ink }: { it: SlideItem; titleColor?: string }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 * fit, minWidth: 0 }}>
      {it.title && <div style={{ fontFamily: bodyFont, fontWeight: 650, fontSize: itemTitle, lineHeight: 1.2, color: titleColor, letterSpacing: "-0.01em" }}>{it.title}</div>}
      {it.text && <div style={{ fontFamily: bodyFont, fontSize: itemText, lineHeight: 1.38, color: muted, whiteSpace: "pre-line" }}>{it.text}</div>}
    </div>
  );

  const marker = (n: number | null, icon?: string, tone: "accent" | "muted" | "danger" = "accent") => (
    <div
      style={{
        width: 58 * fit,
        height: 58 * fit,
        flexShrink: 0,
        borderRadius: look.cards === "rule" ? 4 : 999,
        display: "grid",
        placeItems: "center",
        background: tone === "accent" ? accent : tone === "danger" ? DANGER : alpha(ink, 0.1),
        color: tone === "accent" ? onAccent : tone === "danger" ? "#FFFFFF" : ink,
        fontFamily: headFont,
        fontWeight: 700,
        fontSize: 28 * fit,
      }}
    >
      {icon ? <Icon d={icon} size={30 * fit} color={tone === "accent" ? onAccent : tone === "danger" ? "#FFFFFF" : ink} /> : n}
    </div>
  );

  const content = (() => {
    switch (kind) {
      case "list":
        return (
          <>
            {topRow}
            {heading}
            {body}
            <div style={{ display: "flex", flexDirection: "column", gap: 20 * fit, marginTop: 12 * fit }}>
              {items.map((it, i) => (
                <div key={i} style={{ ...cardBase(), display: "flex", gap: 24 * fit, alignItems: negative ? "center" : "flex-start" }}>
                  {negative ? marker(null, I.cross, "danger") : <span style={{ width: 14 * fit, height: 14 * fit, borderRadius: 99, background: accent, marginTop: 14 * fit, flexShrink: 0 }} />}
                  <ItemText it={it} />
                </div>
              ))}
            </div>
          </>
        );
      case "steps":
        return (
          <>
            {topRow}
            {heading}
            {body}
            <div style={{ display: "flex", flexDirection: "column", gap: 18 * fit, marginTop: 8 * fit }}>
              {items.map((it, i) => (
                <div key={i} style={{ ...cardBase(), display: "flex", gap: 26 * fit, alignItems: "center" }}>
                  {marker(i + 1)}
                  <ItemText it={it} />
                </div>
              ))}
            </div>
          </>
        );
      case "checklist":
        return (
          <>
            {topRow}
            {heading}
            {body}
            <div style={{ display: "grid", gridTemplateColumns: items.length > 4 ? "1fr 1fr" : "1fr", gap: 16 * fit, marginTop: 8 * fit }}>
              {items.map((it, i) => (
                <div key={i} style={{ ...cardBase(), display: "flex", gap: 20 * fit, alignItems: "flex-start" }}>
                  {negative ? marker(null, I.cross, "danger") : marker(null, I.check)}
                  <ItemText it={it} />
                </div>
              ))}
            </div>
          </>
        );
      case "myth_fact": {
        const [myth, fact] = [items[0] ?? { title: "Myth", text: "" }, items[1] ?? { title: "Fact", text: "" }];
        return (
          <>
            {topRow}
            {heading}
            <div style={{ display: "flex", flexDirection: "column", gap: 20 * fit, marginTop: 8 * fit }}>
              <div style={{ ...cardBase(), display: "flex", gap: 22 * fit, alignItems: "flex-start", opacity: 0.9 }}>
                {marker(null, I.cross, "muted")}
                <ItemText it={{ title: myth.title || "Myth", text: myth.text }} titleColor={muted} />
              </div>
              <div style={{ ...cardBase(true), display: "flex", gap: 22 * fit, alignItems: "flex-start" }}>
                {marker(null, I.check)}
                <ItemText it={{ title: fact.title || "Fact", text: fact.text }} titleColor={accent} />
              </div>
            </div>
          </>
        );
      }
      case "comparison": {
        const cols = items.slice(0, 2);
        const neg = (t: string) => /don'?t|avoid|wrong|myth|before|never|not/i.test(t);
        return (
          <>
            {topRow}
            {heading}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 * fit, marginTop: 8 * fit, alignItems: "stretch" }}>
              {cols.map((c, i) => {
                const bad = neg(c.title);
                return (
                  <div key={i} style={{ ...cardBase(!bad), display: "flex", flexDirection: "column", gap: 18 * fit }}>
                    <div style={{ fontFamily: headFont, fontWeight: headWeight, fontSize: 40 * fit * (headMeta.scale ?? 1), color: bad ? muted : accent, letterSpacing: headTracking }}>{c.title}</div>
                    {c.text.split("\n").filter(Boolean).map((line, j) => (
                      <div key={j} style={{ display: "flex", gap: 14 * fit, alignItems: "flex-start", fontFamily: bodyFont, fontSize: itemText, lineHeight: 1.35, color: ink }}>
                        <Icon d={bad ? I.cross : I.check} size={30 * fit} color={bad ? muted : accent} />
                        <span>{line.replace(/^[-•\s]+/, "")}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          </>
        );
      }
      case "cta":
        // closing slide: a recap checklist so it is worth saving (never a near-empty page)
        return (
          <>
            {items.length ? null : iconTileCta}
            {kicker}
            {heading}
            {items.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 * fit, marginTop: 4 * fit }}>
                {items.slice(0, 5).map((it, i) => (
                  <div key={i} style={{ ...cardBase(), display: "flex", gap: 20 * fit, alignItems: "center" }}>
                    {marker(null, I.check)}
                    <ItemText it={it} />
                  </div>
                ))}
              </div>
            )}
            {body}
          </>
        );
      default:
        // hook, statement, highlight
        return (
          <>
            {iconTile}
            {chalk && tipNo ? null : kicker}
            {chalkHeading ?? heading}
            {chalk && kind === "statement" && dashedRule}
            {calloutBody ?? body}
          </>
        );
    }
  })();

  // ---------- background treatments ----------
  const num = String(index + 1).padStart(2, "0");
  const dots = (style: React.CSSProperties) => (
    <div style={{ position: "absolute", backgroundImage: `radial-gradient(${alpha(ink, 0.2)} 2.4px, transparent 3px)`, backgroundSize: "30px 30px", ...style }} />
  );
  /** Inner slides get a quiet graphic layer (big slide number + a template motif) so they never look like a blank page. */
  const innerDeco = () => {
    const motif = (() => {
      switch (design.template) {
        case "clinic":
          return <div style={{ position: "absolute", width: 620, height: 620, right: -300, top: -260, borderRadius: "46% 54% 42% 58%", background: alpha(accent, 0.1) }} />;
        case "counsel":
        case "editorial":
          return (
            <>
              <div style={{ position: "absolute", left: P, right: P, top: 126, height: 2, background: alpha(accent, 0.55) }} />
              <div style={{ position: "absolute", right: 48, bottom: 48, width: 90, height: 90, borderRight: `3px solid ${alpha(accent, 0.6)}`, borderBottom: `3px solid ${alpha(accent, 0.6)}` }} />
            </>
          );
        case "bold":
        case "impact":
          return <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 22, background: accent }} />;
        case "mesh":
        case "noir":
          return null;
        default:
          return <div style={{ position: "absolute", width: 460, height: 460, right: -210, top: -210, borderRadius: "50%", border: `3px solid ${alpha(accent, 0.22)}`, boxShadow: `inset 0 0 0 40px ${alpha(accent, 0.05)}` }} />;
      }
    })();
    return (
      <>
        {motif}
        {dots({ left: P - 10, bottom: 130, width: 210, height: 120, opacity: 0.55, maskImage: "linear-gradient(90deg,#000,transparent)", WebkitMaskImage: "linear-gradient(90deg,#000,transparent)" })}
      </>
    );
  };

  // Chalkboard: grainy charcoal + hand-drawn dashed doodles (pure SVG, exports identically)
  const chalkLayer = () => {
    const grain = `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0'/></filter><rect width='400' height='400' filter='url(#n)'/></svg>`
    )}")`;
    const doodles = [
      "M-20 520 C 80 470, 120 380, 60 330 S 40 220, 140 200",
      "M1100 300 C 1000 340, 960 420, 1010 470 S 1040 560, 980 610",
      "M-20 900 C 70 860, 120 800, 200 820",
      "M1100 820 C 1020 780, 990 720, 1040 660",
    ];
    const d = doodles[index % doodles.length];
    return (
      <>
        <div style={{ position: "absolute", inset: 0, backgroundImage: grain, backgroundSize: "400px 400px", opacity: 0.16, mixBlendMode: "screen" }} />
        <div style={{ position: "absolute", inset: 0, background: "radial-gradient(120% 90% at 50% 40%, transparent 55%, rgba(0,0,0,.35) 100%)" }} />
        {kind !== "cta" && !fullBleed && (
          <svg width={w} height={h} viewBox={`0 0 1080 ${h}`} style={{ position: "absolute", inset: 0 }}>
            <path d={d} fill="none" stroke="#FFFFFF" strokeWidth={6} strokeDasharray="20 18" strokeLinecap="round" opacity={0.85} />
          </svg>
        )}
        {kind === "cta" && (
          <svg width={w} height={h} viewBox={`0 0 1080 ${h}`} style={{ position: "absolute", inset: 0 }}>
            <path d={`M360 ${h - 250} C 480 ${h - 190}, 620 ${h - 200}, 700 ${h - 260} S 800 ${h - 350}, 830 ${h - 370}`} fill="none" stroke="#FFFFFF" strokeWidth={4} strokeDasharray="8 10" opacity={0.8} />
            <path d={`M830 ${h - 380} l 100 -20 l -60 80 z M 858 ${h - 352} l 72 -48`} fill="none" stroke="#FFFFFF" strokeWidth={4} strokeLinejoin="round" />
            <path d={`M330 ${h - 250} c -22 -30 -70 -10 -50 25 c 12 20 50 40 50 40 c 0 0 38 -20 50 -40 c 20 -35 -28 -55 -50 -25 z`} fill={accent} />
          </svg>
        )}
      </>
    );
  };

  const backdrop = (() => {
    if (brandBg) return null; // imported branded background replaces template decoration
    if (chalk) return chalkLayer();
    if (tweet) return null;
    if (paper && !fullBleed)
      return (
        <>
          <div style={{ position: "absolute", inset: 0, backgroundImage: `repeating-linear-gradient(180deg, transparent 0, transparent 61px, ${alpha("#5B8BD9", 0.22)} 61px, ${alpha("#5B8BD9", 0.22)} 63px)`, backgroundPosition: "0 40px" }} />
          <div style={{ position: "absolute", top: 0, bottom: 0, left: P - 34, width: 3, background: alpha("#E4572E", 0.45) }} />
        </>
      );
    if (highlightField)
      return (
        <>
          <div style={{ position: "absolute", width: 900, height: 900, left: -320, bottom: -420, borderRadius: "50%", border: `3px solid ${alpha(onAccent, 0.18)}` }} />
          <div style={{ position: "absolute", width: 520, height: 520, right: -180, top: -160, borderRadius: "50%", background: alpha(onAccent, 0.08) }} />
        </>
      );
    const meshBg =
      look.bg === "mesh" ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `radial-gradient(60% 50% at 85% 10%, ${alpha(accent, 0.38)} 0%, transparent 70%), radial-gradient(55% 45% at 0% 100%, ${alpha("#FF8FB1", 0.35)} 0%, transparent 70%), radial-gradient(40% 40% at 30% 30%, ${alpha("#7FE3FF", 0.3)} 0%, transparent 70%)`,
          }}
        />
      ) : look.bg === "glow" ? (
        <div style={{ position: "absolute", width: 900, height: 900, right: -380, top: -420, borderRadius: "50%", background: `radial-gradient(circle, ${alpha(accent, 0.38)} 0%, transparent 65%)` }} />
      ) : null;
    if (kind === "hook") {
      if (hasImg || meshBg) return meshBg;
      // typographic cover detail, specific to each template
      if (design.template === "counsel" || design.template === "editorial")
        return <div style={{ position: "absolute", left: P, right: P, top: h * 0.28, height: 3, background: accent }} />;
      if (design.template === "clinic")
        return <div style={{ position: "absolute", width: 760, height: 760, right: -300, bottom: -260, borderRadius: "46% 54% 42% 58%", background: alpha(accent, 0.12) }} />;
      if (design.template === "bold" || design.template === "impact") return <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 24, background: accent }} />;
      return <div style={{ position: "absolute", width: 560, height: 560, right: -200, bottom: -200, borderRadius: "50%", background: accent }} />;
    }
    if (fullBleed) return meshBg;
    return (
      <>
        {meshBg}
        {innerDeco()}
      </>
    );
  })();

  const focus = `50% ${slide.style?.focusY ?? 45}%`;
  const img = (style: React.CSSProperties) =>
    // eslint-disable-next-line @next/next/no-img-element
    <img src={bgUrl!} alt="" crossOrigin="anonymous" style={{ objectFit: "cover", objectPosition: focus, display: "block", ...style }} />;

  const headerInk = fullBleed ? "#FFFFFF" : highlightField ? onAccent : ink;
  const logoTop = logoUrl && design.logoPosition.startsWith("top");
  const logoBottom = logoUrl && design.logoPosition.startsWith("bottom");
  const logoEl = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl!} alt="" style={{ height: design.logoSize * 0.7, maxWidth: design.logoSize * 2.6, objectFit: "contain", display: "block" }} />
  );
  const identity = design.name || design.handle;

  // "Tweet" template: profile row like a post on X
  const tweetName = design.name || design.handle?.replace(/^@/, "") || "Your name";
  const tweetHandle = design.handle ? (design.handle.startsWith("@") ? design.handle : `@${design.handle}`) : "";
  const tweetProfile = (
    <div style={{ display: "flex", alignItems: "center", gap: 22 * fit, flexShrink: 0 }}>
      <div style={{ width: 104 * fit, height: 104 * fit, borderRadius: 999, overflow: "hidden", background: alpha(accent, 0.14), display: "grid", placeItems: "center", flexShrink: 0, border: `2px solid ${hair}` }}>
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" crossOrigin="anonymous" style={{ width: "78%", height: "78%", objectFit: "contain" }} />
        ) : (
          <span style={{ fontFamily: bodyFont, fontWeight: 700, fontSize: 44 * fit, color: accent }}>{tweetName.slice(0, 1).toUpperCase()}</span>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.2 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontFamily: bodyFont, fontWeight: 700, fontSize: 36 * fit, color: ink }}>
          {tweetName}
          <svg width={34 * fit} height={34 * fit} viewBox="0 0 24 24" style={{ flexShrink: 0 }}>
            <path d="M12 1.5l2.6 2 3.2-.4 1.2 3 3 1.2-.4 3.2 2 2.6-2 2.6.4 3.2-3 1.2-1.2 3-3.2-.4-2.6 2-2.6-2-3.2.4-1.2-3-3-1.2.4-3.2-2-2.6 2-2.6-.4-3.2 3-1.2 1.2-3 3.2.4z" fill={accent} />
            <path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        {tweetHandle && <span style={{ fontFamily: bodyFont, fontSize: 30 * fit, color: muted }}>{tweetHandle}</span>}
      </div>
    </div>
  );

  const contentAlign: React.CSSProperties =
    kind === "highlight"
      ? { justifyContent: "center", alignItems: "center" }
      : fullBleed
      ? { justifyContent: "flex-end" }
      : { justifyContent: framed ? "flex-start" : "center" };

  return (
    <div
      ref={ref}
      data-slide-id={slide.id}
      style={{ width: w, height: h, position: "relative", overflow: "hidden", background: fieldBg, color: fieldInk, fontFamily: bodyFont }}
    >
      {brandBg && !highlightField && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={brandBg} alt="" crossOrigin="anonymous" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      )}
      {backdrop}

      {fullBleed && (
        <>
          {img({ position: "absolute", inset: 0, width: "100%", height: "100%" })}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(180deg, rgba(0,0,0,${0.15 * (slide.style?.overlay ?? 1)}) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,${Math.min(0.92, 0.82 * (slide.style?.overlay ?? 1))}) 88%)`,
            }}
          />
        </>
      )}

      {split && <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "44%" }}>{img({ width: "100%", height: "100%" })}</div>}

      {/* header */}
      <div
        style={{
          position: "absolute",
          top: 64,
          left: P,
          right: split ? "calc(44% + 40px)" : P,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexDirection: design.logoPosition === "top-right" ? "row-reverse" : "row",
          zIndex: 4,
          fontFamily: bodyFont,
          fontSize: 26,
          color: headerInk,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18, minHeight: 40 }}>
          {tweet && !fullBleed ? null : logoTop ? logoEl : identity ? <span style={{ fontWeight: 650, opacity: 0.9 }}>{identity}</span> : null}
        </div>
        {chalk ? (
          <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: 1.25, fontSize: 24, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ color: accent, fontWeight: 600 }}>{index === total - 1 ? "Thanks for reading" : "Read more"}</span>
            <span style={{ opacity: 0.85 }}>
              Page {String(index + 1).padStart(2, "0")}/{String(total).padStart(2, "0")}
            </span>
          </span>
        ) : (
          <span style={{ fontWeight: 600, opacity: 0.6, fontVariantNumeric: "tabular-nums" }}>
            {index + 1}/{total}
          </span>
        )}
      </div>

      {/* content */}
      <div
        style={{
          position: "absolute",
          top: 150,
          bottom: 150,
          left: P,
          right: split ? "calc(44% + 48px)" : P,
          display: "flex",
          flexDirection: framed && slide.layout === "bottom" ? "column-reverse" : "column",
          gap: 44 * fit,
          zIndex: 3,
        }}
      >
        <div ref={box} style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column", gap, ...contentAlign }}>
          {tweet && !fullBleed && tweetProfile}
          {content}
        </div>
        {framed && (
          <div style={{ height: Math.round(h * (size === "1080x1080" ? 0.36 : 0.4)), flexShrink: 0, borderRadius: Math.max(look.radius, 8), overflow: "hidden" }}>
            {img({ width: "100%", height: "100%" })}
          </div>
        )}
      </div>

      {/* footer */}
      <div
        style={{
          position: "absolute",
          left: P,
          right: split ? "calc(44% + 40px)" : P,
          bottom: 60,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 24,
          zIndex: 4,
          fontFamily: bodyFont,
          fontSize: 24,
          color: headerInk,
        }}
      >
        {chalk ? (
          <>
            <span style={{ position: "absolute", left: 0, right: 0, top: -34, height: 2, background: "rgba(255,255,255,.55)" }} />
            <span style={{ color: accent, fontWeight: 600 }}>{design.handle}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 14, fontWeight: 600 }}>
              Save this post
              <Icon d={I.save} size={34} color={accent} stroke={2.4} />
            </span>
          </>
        ) : (
          <span style={{ fontWeight: 600, opacity: 0.75 }}>{design.name && design.handle ? design.handle : ""}</span>
        )}
        {chalk ? null : logoBottom ? logoEl : index < total - 1 ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: 600, opacity: 0.75 }}>
            {index === 0 ? "Swipe" : ""}
            <Icon d={I.arrow} size={30} color={headerInk} stroke={2.6} />
          </span>
        ) : null}
      </div>
    </div>
  );
});

/** Scales a native-size slide down to a display width. */
export function ScaledSlide({ width, size, children }: { width: number; size: SlideSize; children: React.ReactNode }) {
  const { w, h } = dims(size);
  const s = width / w;
  return (
    <div style={{ width, height: h * s, position: "relative", overflow: "hidden" }}>
      <div style={{ transform: `scale(${s})`, transformOrigin: "top left", width: w, height: h }}>{children}</div>
    </div>
  );
}
