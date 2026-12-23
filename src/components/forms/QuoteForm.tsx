"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { US_STATES } from "@/lib/quote-form-options";
import { SITE } from "@/lib/site";
import {
  SECTIONS, MAILING_COPY, effectiveValues, validate, isVisible, isRequired,
  type Def, type Problem, type Values, type Ctx,
} from "./quote-fields";
import { PARTIAL_MESSAGE, statusFields } from "@/lib/quote/partial";
import { loadQuoteDraft, saveQuoteDraft, clearQuoteDraft, type QuoteDraft } from "@/lib/quote/quoteDraft";

/*
 * /quote - ACORD-complete homeowners / barndominium quote request (Mike 2026-11-17).
 *
 * Real Netlify form: native POST to /quote/success (static export, no fetch, no
 * preventDefault on a valid submit). Every control NAME rendered here (see
 * quote-fields.ts) is registered in public/__forms.html - keep the two in
 * lockstep, Netlify silently drops any field the registration copy lacks.
 * Existing live names are never renamed.
 *
 * Validation: HTML required/pattern/maxLength attrs on every visible required
 * control PLUS validate() in quote-fields.ts. The submit button stays disabled
 * until validate() returns no problems; onSubmit re-runs it and blocks the POST if
 * anything is still wrong (the message names the field).
 *
 * Privacy: DOB and driver's-license values are never logged or echoed; they travel
 * only in the POST body (method POST, never GET), not in the URL or the thank-you page.
 */

const FORM_NAME = "quote";

const inputClass =
  "w-full px-4 py-2.5 border border-border rounded-lg font-body text-sm text-bark focus:outline-none focus:border-forest-green bg-white";
const labelClass = "block font-body text-sm font-bold text-bark mb-1.5";
const errClass = "font-body text-xs text-red-700 mt-1";
const hintClass = "font-body text-xs text-muted mt-1.5";
const h3Class = "font-heading text-lg text-bark font-bold mb-1 mt-6";
const grid2 = "grid grid-cols-1 sm:grid-cols-2 gap-5";
const followUp = "pl-4 border-l-2 border-forest-green/30 space-y-4";

function todayISO(): string {
  const dt = new Date();
  return `${dt.getFullYear()}-${`${dt.getMonth() + 1}`.padStart(2, "0")}-${`${dt.getDate()}`.padStart(2, "0")}`;
}

type Ctl = {
  v: Values;
  today: string;
  set: (name: string, value: string) => void;
  touch: (name: string) => void;
  err: (name: string) => string | null;
};

function Star({ on }: { on: boolean }) {
  return on ? <span className="text-ember-orange ml-1">*</span> : null;
}

/** Keystroke filter so numeric fields only ever hold clean numbers. */
function clean(def: Def, raw: string): string {
  switch (def.kind) {
    case "int": return raw.replace(/\D/g, "");
    case "year": return raw.replace(/\D/g, "").slice(0, 4);
    case "zip": return raw.replace(/\D/g, "").slice(0, 5);
    case "money":
    case "dec": {
      const x = raw.replace(/[^0-9.]/g, "");
      const i = x.indexOf(".");
      return i < 0 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, "");
    }
    default: return raw;
  }
}

function Control({ c, def, req }: { c: Ctl; def: Def; req: boolean }) {
  const e = c.err(def.name);
  const val = c.v[def.name] ?? "";
  const common = {
    id: def.name, name: def.name, required: req,
    "aria-invalid": e ? true : undefined,
    onBlur: () => c.touch(def.name),
  } as const;

  if (def.kind === "radio") {
    const opts = def.options ?? [];
    return (
      <fieldset className="border-0 p-0 m-0" aria-invalid={e ? true : undefined}>
        <legend className={labelClass}>{def.label}<Star on={req} /></legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {opts.map((o) => (
            <label key={o} className="inline-flex items-center gap-2 font-body text-sm text-bark cursor-pointer">
              <input
                type="radio" name={def.name} value={o} required={req} checked={val === o}
                onChange={() => { c.set(def.name, o); c.touch(def.name); }} className="w-4 h-4"
              />
              {o}
            </label>
          ))}
        </div>
        {e && <p className={errClass} role="alert">{e}</p>}
      </fieldset>
    );
  }

  let field: React.ReactNode;
  if (def.kind === "select" || def.kind === "state") {
    field = (
      <select {...common} value={val} onChange={(ev) => c.set(def.name, ev.target.value)} className={inputClass}>
        <option value="">Select...</option>
        {def.kind === "state"
          ? US_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)
          : (def.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  } else if (def.kind === "area") {
    field = (
      <textarea
        {...common} rows={def.rows ?? 3} maxLength={def.max} value={val}
        onChange={(ev) => c.set(def.name, ev.target.value)}
        className="w-full px-4 py-2.5 border border-border rounded-lg font-body text-sm text-bark focus:outline-none focus:border-forest-green resize-none bg-white"
      />
    );
  } else {
    const type = def.kind === "date" ? "date" : def.kind === "email" ? "email" : def.kind === "tel" ? "tel" : "text";
    const inputMode =
      def.kind === "int" || def.kind === "year" || def.kind === "zip" ? "numeric"
      : def.kind === "money" || def.kind === "dec" ? "decimal"
      : def.kind === "tel" ? "tel" : def.kind === "email" ? "email" : "text";
    const pattern =
      def.kind === "zip" ? "[0-9]{5}" : def.kind === "year" ? "[0-9]{4}" : def.kind === "int" ? "[0-9]*"
      : def.kind === "money" || def.kind === "dec" ? "[0-9]*\\.?[0-9]*" : undefined;
    let min: string | undefined, max: string | undefined;
    if (def.kind === "date" && c.today !== "0000-00-00") {
      if (def.date === "future") min = c.today;
      if (def.date === "past" || def.date === "dob") max = c.today;
    }
    field = (
      <input
        {...common} type={type} inputMode={inputMode} pattern={pattern} min={min} max={max}
        maxLength={def.kind === "date" ? undefined : def.max}
        autoComplete={def.auto ?? (def.kind === "int" || def.kind === "money" ? "off" : undefined)}
        value={val} onChange={(ev) => c.set(def.name, clean(def, ev.target.value))}
        className={inputClass}
      />
    );
  }
  return (
    <div>
      <label htmlFor={def.name} className={labelClass}>{def.label}<Star on={req} /></label>
      {field}
      {def.hint && <p className={hintClass}>{def.hint}</p>}
      {def.kind === "area" && def.max && <p className={hintClass}>{val.length} / {def.max} characters</p>}
      {e && <p className={errClass} role="alert">{e}</p>}
    </div>
  );
}

type Chunk = { key: string; kind: "grid" | "yn" | "full" | "heading"; lvl: boolean; defs: Def[] };

function chunkDefs(defs: Def[]): Chunk[] {
  const out: Chunk[] = [];
  for (const def of defs) {
    const kind: Chunk["kind"] =
      def.kind === "heading" ? "heading"
      : def.kind === "area" ? "full"
      : def.kind === "radio" ? ((def.options ?? []).length === 2 && def.options?.[0] === "Yes" ? "yn" : "full")
      : "grid";
    const lvl = !!def.lvl;
    const last = out[out.length - 1];
    if (last && last.kind === kind && last.lvl === lvl && (kind === "grid" || kind === "yn")) last.defs.push(def);
    else out.push({ key: def.name, kind, lvl, defs: [def] });
  }
  return out;
}

export function QuoteForm() {
  const [values, setValues] = useState<Values>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [attempted, setAttempted] = useState(false);
  const [today, setToday] = useState("0000-00-00");
  useEffect(() => setToday(todayISO()), []);

  const eff = useMemo(() => effectiveValues(values, today), [values, today]);
  const problems = useMemo(() => validate(values, today), [values, today]);
  const byName = useMemo(() => {
    const m: Record<string, Problem> = {};
    for (const x of problems) if (!m[x.name]) m[x.name] = x;
    return m;
  }, [problems]);
  const valid = problems.length === 0 && today !== "0000-00-00";

  const c: Ctl = {
    v: values, today,
    set: (name, value) => setValues((prev) => ({ ...prev, [name]: value })),
    touch: (name) => setTouched((prev) => ({ ...prev, [name]: true })),
    err: (name) => (attempted || touched[name] ? byName[name]?.message ?? null : null),
  };
  const ctx: Ctx = { today };

  // ---- partial send + on-device draft (partial-save rollout; the CCA pattern proven live
  // 2026-12-23). A partial is the visitor's "send what I have so far": the same field set a
  // complete send posts, with the two _info keys appended. Date-of-birth and driver's-license
  // values are never drafted and never in a partial (host rule); the attestation checkbox is
  // blanked in a partial because it only means something on a complete send; complete sends
  // are unchanged apart from carrying the status pair.
  // josh-sms mail 101 rule, every form: any "accurate and complete" / signature box is never
  // sent in a partial, never drafted, and never restored as ticked from a draft.
  const SENSITIVE = ["dateOfBirth", "coApplicantDateOfBirth", "driverLicenseNumber", "applicantAttestation"];
  const [partialBtn, setPartialBtn] = useState<"idle" | "sending" | "sent">("idle");
  const [partialResult, setPartialResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [sensitiveRestoreNote, setSensitiveRestoreNote] = useState(false);
  const [resume, setResume] = useState<QuoteDraft | null>(null);
  const [resumeOpen, setResumeOpen] = useState(false);
  const hydrated = useRef(false); // autosave stays off until the restore decision was made
  const partialResultRef = useRef<HTMLDivElement | null>(null);

  const nameGiven = (values.name ?? "").trim() !== "";
  const contactTyped = (values.phone ?? "").trim() !== "" || (values.email ?? "").trim() !== "";
  const emailInvalid = (values.email ?? "").trim() !== "" && problems.some((x) => x.name === "email");
  const canPartial = nameGiven && contactTyped && !emailInvalid;
  const hasAnyAnswer = Object.values(values).some((val) => String(val ?? "").trim() !== "");

  // The missing list comes from the full validation (problems), never from the DOM: every
  // still-empty item a complete send would refuse, in validation order. A ";" inside a
  // label becomes "," in the list only; the visible label is unchanged.
  const missingLabels = () =>
    problems.filter((x) => String(values[x.name] ?? "").trim() === "").map((x) => x.label.replace(/;/g, ","));

  // Any answer change re-arms a Sent button.
  useEffect(() => {
    setPartialBtn((s) => (s === "sent" ? "idle" : s));
  }, [values]);

  // Bring the partial result into view when it appears.
  useEffect(() => {
    if (!partialResult) return;
    let behavior: ScrollBehavior = "smooth";
    try {
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) behavior = "auto";
    } catch { /* keep smooth */ }
    partialResultRef.current?.scrollIntoView({ block: "nearest", behavior });
  }, [partialResult]);

  // Draft restore: the visitor chooses; autosave stays off until they do.
  useEffect(() => {
    const d = loadQuoteDraft();
    if (d && Object.keys(d.data).length > 0) {
      setResume(d);
      setResumeOpen(true);
      return;
    }
    hydrated.current = true;
  }, []);

  // Autosave on every change. Sensitive values are never saved; the draft expires after
  // 30 days (checked on load) and is cleared by a full submit.
  useEffect(() => {
    if (!hydrated.current) return;
    saveQuoteDraft(values as Record<string, string>, SENSITIVE);
  }, [values]);

  const continueDraft = () => {
    if (resume) {
      const known = new Set<string>(["notes"]);
      for (const sec of SECTIONS) for (const d of sec.defs) known.add(d.name);
      const next: Record<string, string> = { ...values };
      for (const [k, val] of Object.entries(resume.data)) {
        if (SENSITIVE.includes(k)) continue; // belt and braces: never saved either
        if (known.has(k)) next[k] = val;
      }
      setValues(next);
      setSensitiveRestoreNote(true); // sensitive values were never saved: type them again
    }
    setResumeOpen(false);
    setResume(null);
    hydrated.current = true;
  };
  const startOver = () => {
    clearQuoteDraft();
    setResumeOpen(false);
    setResume(null);
    hydrated.current = true;
  };

  const sendPartial = async () => {
    setPartialBtn("sending");
    setPartialResult(null);
    try {
      const payload: Record<string, string> = {};
      for (const [k, val] of Object.entries(effectiveValues(values, today))) payload[k] = String(val ?? "");
      payload.applicantAttestation = ""; // an attestation to completeness belongs to a complete send only
      const sensitiveLabels: Record<string, string> = {
        dateOfBirth: "Date of birth", coApplicantDateOfBirth: "Co-applicant date of birth", driverLicenseNumber: "Driver license number",
      };
      const typedSensitive = SENSITIVE.filter((k) => k !== "applicantAttestation" && String(values[k] ?? "").trim() !== "");
      for (const k of SENSITIVE) payload[k] = ""; // never in a partial; complete sends are unchanged
      const labels = [...missingLabels()];
      for (const k of typedSensitive) labels.push(`${sensitiveLabels[k] ?? k} (entered, not included in a partial)`);
      Object.assign(payload, statusFields("partial", labels));
      const res = await fetch("/__forms.html", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ "form-name": FORM_NAME, ...payload }).toString(),
      });
      if (!res.ok) throw new Error(String(res.status));
      setPartialResult({ ok: true, text: PARTIAL_MESSAGE });
      setPartialBtn("sent");
    } catch {
      setPartialResult({ ok: false, text: `Something went wrong sending what you have. Please call us at ${SITE.phone} or try again.` });
      setPartialBtn("idle");
    }
  };

  function onSubmit(ev: FormEvent<HTMLFormElement>) {
    setAttempted(true);
    if (!valid) {
      ev.preventDefault();
      const first = problems[0];
      if (first) (document.getElementsByName(first.name)[0] as HTMLElement | undefined)?.focus();
      return;
    }
    clearQuoteDraft(); // a full submit clears the saved draft
    // fall through to the native POST so Netlify Forms receives it.
  }

  const renderDef = (def: Def) => {
    if (!isVisible(def, eff, ctx)) return null;
    return <Control key={def.name} c={c} def={def} req={isRequired(def, eff, ctx)} />;
  };

  return (
    <form
      name={FORM_NAME}
      method="POST"
      action="/quote/success"
      data-netlify="true"
      data-netlify-honeypot="bot-field"
      className="space-y-5"
      onSubmit={onSubmit}
    >
      <input type="hidden" name="form-name" value={FORM_NAME} />
      {/* every send carries the status pair; the native POST is otherwise unchanged */}
      <input type="hidden" name="_info_submission_status" value="complete" />
      <input type="hidden" name="_info_missing_fields" value="" />
      <p className="hidden">
        <label>Don&apos;t fill this out if you&apos;re human: <input name="bot-field" /></label>
      </p>

      {/* Draft restore (partial-save rollout): the visitor chooses; autosave stays off until
          they do, so their choice is respected. */}
      {resumeOpen && resume && (
        <div className="bg-white border border-border rounded-lg p-4 font-body text-sm text-bark" role="status" data-testid="resume-prompt">
          <p>
            <b>Continue where you left off?</b> Your answers from {new Date(resume.savedAt).toLocaleDateString()} are still on this device.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" data-testid="resume-continue" onClick={continueDraft}
              className="min-h-[44px] px-4 py-2 rounded-lg border-2 border-forest-green/40 font-bold text-sm text-bark bg-white hover:bg-forest-green-50">
              Continue where I left off
            </button>
            <button type="button" data-testid="resume-start-over" onClick={startOver}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-border font-bold text-sm text-bark bg-white hover:bg-forest-green-50">
              Start over
            </button>
          </div>
        </div>
      )}
      {sensitiveRestoreNote && !(values.driverLicenseNumber ?? "").trim() && (
        <p className="font-body text-xs text-muted" data-testid="sensitive-restore-note">
          For your security the date of birth and driver&apos;s license number are not saved on this device — please type them again.
        </p>
      )}

      <div className="bg-forest-green-50 border border-forest-green/30 rounded-lg p-4" role="note" data-testid="quote-notice">
        <p className="font-body text-sm text-bark font-bold">
          This is a complete, end-to-end quote request. We need all of the information below to prepare your quote. Please complete every field. Once your quote is prepared, you can review it and discuss it with your agent.
        </p>
      </div>

      {/* Derived values submitted with the form (no user input) */}
      <input type="hidden" name="lossDescription" value={eff.lossDescription ?? ""} />
      {eff.hasLossesLast5Years === "No" && <input type="hidden" name="lossCount" value="0" />}
      {eff.mailingAddressSameAsProperty === "Yes" &&
        MAILING_COPY.map(([, to]) => <input key={to} type="hidden" name={to} value={eff[to] ?? ""} />)}

      {SECTIONS.map((sec) => (
        <Fragment key={sec.title}>
          <h3 className={h3Class}>{sec.title}</h3>
          {sec.intro && <p className={hintClass}>{sec.intro}</p>}
          {chunkDefs(sec.defs.filter((d) => isVisible(d, eff, ctx))).map((ch) => {
            if (ch.kind === "heading") {
              return <p key={ch.key} className="font-body text-xs font-bold uppercase tracking-widest text-muted pt-3">{ch.defs[0].label}</p>;
            }
            const cls = ch.kind === "grid" ? grid2 : ch.kind === "yn" ? "grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4" : "space-y-4";
            const body = <div className={cls}>{ch.defs.map(renderDef)}</div>;
            return <div key={ch.key} className={ch.lvl ? followUp : undefined}>{body}</div>;
          })}
          {sec.title === "Mailing Address" && eff.mailingAddressSameAsProperty === "Yes" && (
            <p className={hintClass}>We will use your property address as your mailing address.</p>
          )}
        </Fragment>
      ))}

      <h3 className={h3Class}>Additional Notes</h3>
      <div>
        <label htmlFor="notes" className={labelClass}>Anything else we should know (optional)</label>
        <textarea
          id="notes" name="notes" rows={3} value={values.notes ?? ""} onChange={(ev) => c.set("notes", ev.target.value)}
          placeholder="Still building (need builders risk)? Attached shop or outbuildings? Coverage questions..."
          className="w-full px-4 py-2.5 border border-border rounded-lg font-body text-sm text-bark focus:outline-none focus:border-forest-green resize-none bg-white"
        />
      </div>

      <h3 className={h3Class}>Confirmation</h3>
      <p className={hintClass}>
        Do not enter a Social Security number, card number, or bank details anywhere on this form. Payment is arranged with your agent when you bind coverage.
      </p>
      <div>
        <label className="inline-flex items-start gap-2 font-body text-sm text-bark cursor-pointer">
          <input
            type="checkbox" name="applicantAttestation" value="Yes" required checked={values.applicantAttestation === "Yes"}
            onChange={(ev) => { c.set("applicantAttestation", ev.target.checked ? "Yes" : ""); c.touch("applicantAttestation"); }}
            className="w-4 h-4 mt-0.5"
          />
          <span>I confirm the information above is accurate and complete to the best of my knowledge as of today. Your signature happens when your quote is bound.<Star on /></span>
        </label>
        {c.err("applicantAttestation") && <p className={errClass} role="alert">{c.err("applicantAttestation")}</p>}
      </div>

      <button
        type="submit"
        disabled={!valid}
        data-testid="quote-submit"
        className="w-full bg-ember-orange text-white py-3.5 rounded-lg font-body font-bold hover:bg-ember-orange-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        Get My Barndo Insurance Quote →
      </button>

      {/* Partial send (partial-save rollout): a name plus a phone or an email is enough to
          send what is filled so far. The result renders directly underneath and scrolls
          into view; the native complete POST is unchanged. */}
      {canPartial && (
        <div className="mt-3" data-testid="partial-after-contact">
          <button type="button" data-testid="send-partial" disabled={partialBtn === "sending"} onClick={() => { void sendPartial(); }}
            className="w-full min-h-[44px] px-6 py-3 font-body font-semibold rounded-lg border-2 border-forest-green/40 text-bark bg-white hover:bg-forest-green-50 disabled:opacity-50">
            {partialBtn === "sending" ? "Sending..." : partialBtn === "sent" ? "Sent" : "Send what I have so far"}
          </button>
          {partialResult && (
            <div ref={partialResultRef} style={{ scrollMarginTop: "96px", scrollMarginBottom: "120px" }}
              role={partialResult.ok ? "status" : "alert"} data-testid="partial-result"
              className={`mt-3 px-4 py-3 rounded-lg font-body text-sm font-medium border ${partialResult.ok ? "border-forest-green/40 bg-forest-green-50 text-bark" : "border-red-300 bg-red-50 text-red-700"}`}>
              {partialResult.text}
            </div>
          )}
        </div>
      )}
      {!canPartial && hasAnyAnswer && (
        <p className="font-body text-xs text-muted" data-testid="partial-blocked-note">
          Add your full legal name and a phone number or email, and you can send what you have so far.
        </p>
      )}
      {!valid && (
        <div className="font-body text-xs text-muted" data-testid="quote-missing" aria-live="polite">
          <p className="font-bold text-bark mb-1">Still needed before you can submit ({problems.length}):</p>
          <ul className="list-disc pl-5 space-y-0.5">
            {problems.slice(0, 10).map((x) => <li key={x.name}>{x.label}</li>)}
          </ul>
          {problems.length > 10 && (
            <details className="mt-1">
              <summary className="cursor-pointer font-bold text-bark">and {problems.length - 10} more (show all)</summary>
              <ul className="list-disc pl-5 space-y-0.5 mt-1" data-testid="quote-missing-all">
                {problems.slice(10).map((x) => <li key={x.name}>{x.label}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </form>
  );
}
