"use client";

/**
 * LessonsPanel (G1) — self-contained client UI for the lessons queue.
 *
 * Deliberately zero dependencies on existing QB components so the patch
 * is pure-additive. Uses the v1 lessons API; CSRF via the double-submit
 * cookie (qb_cms_csrf → X-CSRF-Token), same as the rest of the app.
 *
 * The reviewing teacher edits Urdu text DIRECTLY — her wording wins —
 * then presses the workflow button (e.g. Approve). That is the
 * "درستی applied verbatim" principle, now enforced by software.
 */

import { useCallback, useEffect, useState } from "react";

interface AvailableAction { action: string; toState: string; label: string }
interface Lesson {
  displayId: string; lessonNo: number; titleUr: string; state: string;
  notesHtmlUr: string | null; audioScriptUr: string | null;
  submissionTaskUr: string | null; glossaryJson: any; selfchecksJson: any;
  availableActions: AvailableAction[];
}

const STATE_UR: Record<string, string> = {
  draft: "مسودہ", scholar_review: "زیرِ جائزہ (عالم)", senior_review: "زیرِ جائزہ (سینئر)",
  admin_review: "زیرِ جائزہ (منتظم)", rework: "دوبارہ کام", approved: "منظور شدہ", published: "شائع شدہ",
};
const STATE_COLOR: Record<string, string> = {
  draft: "#8a7a62", scholar_review: "#a86b1d", senior_review: "#a86b1d",
  admin_review: "#a0402c", rework: "#a0402c", approved: "#5b7a3a", published: "#2e5a8a",
};

function csrf(): string {
  const m = document.cookie.match(/(?:^|;\s*)qb_cms_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

/** Harakat + Arabic punctuation palette. Combining marks render on a
 *  dotted carrier circle (◌) in the button label for visibility. */
const HARAKAT: { ch: string; label: string }[] = [
  { ch: "\u064E", label: "◌َ" },  // fatha
  { ch: "\u0650", label: "◌ِ" },  // kasra
  { ch: "\u064F", label: "◌ُ" },  // damma
  { ch: "\u0652", label: "◌ْ" },  // sukun
  { ch: "\u0651", label: "◌ّ" },  // shadda
  { ch: "\u064B", label: "◌ً" },  // fathatain
  { ch: "\u064D", label: "◌ٍ" },  // kasratain
  { ch: "\u064C", label: "◌ٌ" },  // dammatain
  { ch: "\u0670", label: "◌ٰ" },  // khari zabar (superscript alef)
  { ch: "\u0653", label: "◌ٓ" },  // madda above
  { ch: "ء", label: "ء" }, { ch: "أ", label: "أ" }, { ch: "إ", label: "إ" },
  { ch: "ؤ", label: "ؤ" }, { ch: "ئ", label: "ئ" }, { ch: "آ", label: "آ" },
  { ch: "،", label: "،" }, { ch: "؛", label: "؛" }, { ch: "؟", label: "؟" }, { ch: "۔", label: "۔" },
];

export default function LessonsPanel({ slug }: { slug: string }) {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [role, setRole] = useState("");
  const [open, setOpen] = useState<Lesson | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/v1/projects/${slug}/lessons`);
    if (!r.ok) { setMsg("لوڈ نہیں ہو سکا — لاگ ان اور اجازت دیکھیں"); return; }
    const j = await r.json();
    setLessons(j.lessons); setRole(j.role);
  }, [slug]);
  useEffect(() => { load(); }, [load]);

  async function saveOpen(): Promise<boolean> {
    if (!open) return false;
    setBusy(true); setMsg("");
    const r = await fetch(`/api/v1/projects/${slug}/lessons/${open.displayId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
      body: JSON.stringify({
        titleUr: open.titleUr,
        notesHtmlUr: open.notesHtmlUr,
        audioScriptUr: open.audioScriptUr,
        submissionTaskUr: open.submissionTaskUr,
      }),
    });
    setBusy(false);
    if (!r.ok) { setMsg("محفوظ نہیں ہوا — دوبارہ کوشش کریں"); return false; }
    setMsg("محفوظ ہو گیا ✓"); load(); return true;
  }

  async function doAction(action: string) {
    if (!open) return;
    const saved = await saveOpen();          // edits always saved before transition
    if (!saved) return;
    setBusy(true);
    const r = await fetch(`/api/v1/projects/${slug}/lessons/${open.displayId}/transition`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf() },
      body: JSON.stringify({ action }),
    });
    setBusy(false);
    if (!r.ok) { const e = await r.json().catch(() => null); setMsg(e?.error?.message || "منتقلی ناکام"); return; }
    setOpen(null); setMsg(""); load();
  }

  type FieldKey = "titleUr" | "notesHtmlUr" | "audioScriptUr" | "submissionTaskUr";
  const [lastField, setLastField] = useState<FieldKey>("notesHtmlUr");

  function setField(key: FieldKey, val: string) {
    setOpen((o) => (o ? { ...o, [key]: val } : o));
  }

  function insertMark(ch: string) {
    if (!open) return;
    const el = document.querySelector<HTMLTextAreaElement>(`textarea[data-field="${lastField}"]`);
    const cur = (open[lastField] as string | null) ?? "";
    const start = el ? el.selectionStart : cur.length;
    const end = el ? el.selectionEnd : cur.length;
    setField(lastField, cur.slice(0, start) + ch + cur.slice(end));
    if (el) {
      requestAnimationFrame(() => {
        el.focus();
        el.selectionStart = el.selectionEnd = start + ch.length;
      });
    }
  }

  const ta = (key: FieldKey, rows = 8, label = "") => (
    <label style={{ display: "block", marginBottom: 12 }}>
      <span style={{ fontSize: 13, color: "#5a4a36" }}>{label}</span>
      <textarea dir="rtl" value={(open?.[key] as string | null) ?? ""} rows={rows}
        data-field={key}
        onFocus={() => setLastField(key)}
        onChange={(e) => setField(key, e.target.value)}
        style={{ width: "100%", fontFamily: "'Noto Nastaliq Urdu','Amiri',serif", fontSize: 16,
                 lineHeight: 2, padding: 10, border: "1px solid #d9cdb0", borderRadius: 8, background: "#fffbf0" }} />
    </label>
  );

  const harakatBar = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 10,
                  background: "#f5efe1", border: "1px solid #d9cdb0", borderRadius: 8, padding: "6px 8px" }}>
      <span style={{ fontSize: 12, color: "#8a7a62", alignSelf: "center", marginLeft: 6 }}>حرکات:</span>
      {HARAKAT.map((h) => (
        <button key={h.ch} type="button"
          onMouseDown={(e) => e.preventDefault() /* keep textarea focus */}
          onClick={() => insertMark(h.ch)}
          title={h.ch}
          style={{ fontFamily: "'Amiri',serif", fontSize: 18, lineHeight: 1.4, minWidth: 34,
                   padding: "2px 6px", border: "1px solid #d9cdb0", borderRadius: 6,
                   background: "#fff", cursor: "pointer", color: "#4a2d18" }}>
          {h.label}
        </button>
      ))}
    </div>
  );

  return (
    <div dir="rtl" style={{ maxWidth: 900, margin: "0 auto", padding: "20px 14px",
         fontFamily: "'Noto Nastaliq Urdu','Amiri',serif", color: "#2a2218" }}>
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>اسباق — جائزہ و ترمیم</h1>
      <p style={{ fontSize: 13, color: "#8a7a62", marginBottom: 16 }}>
        کردار: {role || "…"} · ترمیم کے بعد نیچے کا فیصلہ بٹن دبائیں — ترامیم خودبخود محفوظ ہو کر ہی منتقلی ہوتی ہے۔
      </p>
      {msg && <div style={{ background: "#efe6cc", borderRadius: 8, padding: "6px 12px", marginBottom: 12, fontSize: 14 }}>{msg}</div>}

      {!open && lessons.map((l) => (
        <button key={l.displayId} onClick={() => setOpen({ ...l })}
          style={{ display: "flex", width: "100%", alignItems: "center", gap: 12, textAlign: "right",
                   background: "#fffbf0", border: "1px solid #d9cdb0", borderRadius: 10,
                   padding: "10px 14px", marginBottom: 8, cursor: "pointer", fontFamily: "inherit" }}>
          <span style={{ minWidth: 60, color: "#8a7a62", fontSize: 13 }}>{l.displayId}</span>
          <span style={{ flex: 1, fontSize: 16 }}>{l.titleUr}</span>
          <span style={{ fontSize: 12, color: "#fff", background: STATE_COLOR[l.state] || "#888",
                         borderRadius: 999, padding: "2px 10px" }}>{STATE_UR[l.state] || l.state}</span>
        </button>
      ))}
      {!open && !lessons.length && <p style={{ color: "#8a7a62" }}>کوئی سبق موجود نہیں۔</p>}

      {open && (
        <div style={{ background: "#fffbf0", border: "1px solid #d9cdb0", borderRadius: 12, padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
            <b>{open.displayId} — سبق {open.lessonNo}</b>
            <button onClick={() => { setOpen(null); setMsg(""); }}
              style={{ fontFamily: "inherit", background: "none", border: "none", color: "#6b4226",
                       cursor: "pointer", textDecoration: "underline" }}>← فہرست پر واپس</button>
          </div>
          {harakatBar}
          {ta("titleUr", 2, "عنوان")}
          {ta("notesHtmlUr", 14, "استاد کے نوٹس (HTML)")}
          {ta("audioScriptUr", 4, "آڈیو کا خاکہ")}
          {ta("submissionTaskUr", 3, "جمع کرانے کا کام")}

          <details style={{ marginBottom: 12 }}>
            <summary style={{ cursor: "pointer", color: "#6b4226" }}>اصطلاحات اور خود جانچ (صرف مطالعہ — ترمیم G2 میں)</summary>
            <pre dir="ltr" style={{ fontSize: 12, whiteSpace: "pre-wrap", background: "#f5efe1", padding: 10, borderRadius: 8 }}>
{JSON.stringify({ glossary: open.glossaryJson, selfchecks: open.selfchecksJson }, null, 2)}
            </pre>
          </details>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button disabled={busy} onClick={saveOpen}
              style={{ fontFamily: "inherit", padding: "8px 18px", borderRadius: 8, border: "1px solid #d9cdb0",
                       background: "#fff", cursor: "pointer" }}>صرف محفوظ کریں</button>
            {open.availableActions.map((a) => (
              <button key={a.action} disabled={busy} onClick={() => doAction(a.action)}
                style={{ fontFamily: "inherit", padding: "8px 18px", borderRadius: 8, border: "none",
                         background: "#6b4226", color: "#fffbf0", cursor: "pointer" }}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
