import { useMemo, useState, type ReactNode } from "react";
import Select, { type StylesConfig } from "react-select";

// ----------------------------------------------------------------- inputs
export interface Opt<V = string> { value: V; label: string }

const selectStyles: StylesConfig<Opt<never>, boolean> = {
  control: (b, s) => ({ ...b, background: "var(--bg2)", borderColor: s.isFocused ? "var(--accent)" : "var(--border)", boxShadow: "none", minHeight: 36 }),
  menu: (b) => ({ ...b, background: "var(--bg2)", border: "1px solid var(--border)", zIndex: 30 }),
  option: (b, s) => ({ ...b, background: s.isFocused ? "var(--hover)" : "transparent", color: "var(--fg)", cursor: "pointer" }),
  multiValue: (b) => ({ ...b, background: "var(--hover)" }),
  multiValueLabel: (b) => ({ ...b, color: "var(--fg)" }),
  singleValue: (b) => ({ ...b, color: "var(--fg)" }),
  input: (b) => ({ ...b, color: "var(--fg)" }),
  placeholder: (b) => ({ ...b, color: "var(--muted)" }),
  menuPortal: (b) => ({ ...b, zIndex: 50 }),
};

export function Field({ label, children, help }: { label?: ReactNode; children: ReactNode; help?: string }) {
  return <label className="field" title={help}>{label && <span className="flabel">{label}</span>}{children}</label>;
}

/** Multi-select with type-to-filter. Value type can be string or number. */
export function MultiSelect<V extends string | number>({ label, options, value, onChange, placeholder, max, format }: {
  label?: string; options: V[]; value: V[]; onChange: (v: V[]) => void; placeholder?: string; max?: number; format?: (v: V) => string;
}) {
  const opts = useMemo(() => options.map((o) => ({ value: o, label: format ? format(o) : String(o) })), [options, format]);
  const sel = value.map((v) => opts.find((o) => o.value === v)).filter(Boolean) as Opt<V>[];
  return <Field label={label}>
    <Select isMulti options={opts} value={sel} placeholder={placeholder ?? "Select…"} styles={selectStyles as never}
      isOptionDisabled={() => max != null && value.length >= max} menuPortalTarget={document.body}
      onChange={(v) => onChange((v as Opt<V>[]).map((o) => o.value))} />
  </Field>;
}

export function SingleSelect<V extends string | number>({ label, options, value, onChange, placeholder, format }: {
  label?: string; options: V[]; value: V | null; onChange: (v: V | null) => void; placeholder?: string; format?: (v: V) => string;
}) {
  const opts = useMemo(() => options.map((o) => ({ value: o, label: format ? format(o) : String(o) })), [options, format]);
  return <Field label={label}>
    <Select isClearable options={opts} value={opts.find((o) => o.value === value) ?? null} placeholder={placeholder ?? "Select…"}
      styles={selectStyles as never} menuPortalTarget={document.body} onChange={(o) => onChange((o as Opt<V> | null)?.value ?? null)} />
  </Field>;
}

export function Segmented<V extends string>({ label, options, value, onChange }: { label?: string; options: V[]; value: V; onChange: (v: V) => void }) {
  return <Field label={label}><div className="seg">{options.map((o) =>
    <button key={o} type="button" className={o === value ? "on" : ""} onClick={() => onChange(o)}>{o}</button>)}</div></Field>;
}

export function Slider({ label, min, max, step = 1, value, onChange }: { label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void }) {
  const v = Math.min(Math.max(value, min), max);
  return <Field label={<>{label}: <b>{v}</b></>}>
    <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => onChange(+e.target.value)} />
  </Field>;
}

export function NumberInput({ label, min, max, step = 1, value, onChange, help }: { label: string; min?: number; max?: number; step?: number; value: number; onChange: (v: number) => void; help?: string }) {
  return <Field label={label} help={help}>
    <input type="number" min={min} max={max} step={step} value={value}
      onChange={(e) => { const x = parseFloat(e.target.value); if (Number.isFinite(x)) onChange(x); }} />
  </Field>;
}

export function Checkbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>;
}

export function FileButton({ label, accept, onFile }: { label: string; accept: string; onFile: (text: string, name: string) => void }) {
  return <label className="btn file">{label}<input type="file" accept={accept} hidden onChange={async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(await f.text(), f.name);
  }} /></label>;
}

export function Expander({ title, children, open = false }: { title: ReactNode; children: ReactNode; open?: boolean }) {
  return <details className="expander" open={open}><summary>{title}</summary><div className="expbody">{children}</div></details>;
}

export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: K[]; value: K; onChange: (k: K) => void }) {
  return <div className="tabs" role="tablist">{tabs.map((t) =>
    <button key={t} role="tab" aria-selected={t === value} className={t === value ? "on" : ""} onClick={() => onChange(t)}>{t}</button>)}</div>;
}

export function Metric({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return <div className="metric"><div className="mlabel">{label}</div><div className="mvalue">{value}</div>{sub && <div className="msub">{sub}</div>}</div>;
}

export const Note = ({ children }: { children: ReactNode }) => <p className="caption">{children}</p>;
export const Info = ({ children, kind = "info" }: { children: ReactNode; kind?: "info" | "warn" | "error" }) => <div className={`info ${kind}`}>{children}</div>;

// ----------------------------------------------------------------- table
export interface Col<R> { key: string; label: string; get: (r: R) => string | number | null | undefined; fmt?: (v: number) => string; align?: "left" | "right" | "center"; sortable?: boolean }

export function Table<R>({ rows, cols, maxHeight, initialSort, rowKey, onRowClick }: {
  rows: R[]; cols: Col<R>[]; maxHeight?: number; initialSort?: { key: string; desc: boolean }; rowKey?: (r: R, i: number) => string | number;
  onRowClick?: (r: R) => void;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((x) => x.key === sort.key);
    if (!c) return rows;
    const dir = sort.desc ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = c.get(a), y = c.get(b);
      if (x == null || (typeof x === "number" && Number.isNaN(x))) return 1;
      if (y == null || (typeof y === "number" && Number.isNaN(y))) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir;
    });
  }, [rows, cols, sort]);
  const show = (c: Col<R>, r: R) => {
    const v = c.get(r);
    if (v == null || (typeof v === "number" && Number.isNaN(v))) return "";
    return typeof v === "number" && c.fmt ? c.fmt(v) : String(v);
  };
  return <div className="tablewrap" style={{ maxHeight }}>
    <table className="dt"><thead><tr>{cols.map((c) =>
      <th key={c.key} className={c.align ?? ""} onClick={() => c.sortable === false ? undefined : setSort((s) => s?.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: rows.length > 0 && typeof c.get(rows[0]) === "number" })}>
        {c.label}{sort?.key === c.key ? (sort.desc ? " ↓" : " ↑") : ""}</th>)}</tr></thead>
      <tbody>{sorted.map((r, i) => <tr key={rowKey ? rowKey(r, i) : i} onClick={onRowClick ? () => onRowClick(r) : undefined}>
        {cols.map((c) => <td key={c.key} className={c.align ?? (typeof c.get(r) === "number" ? "right" : "")}>{show(c, r)}</td>)}</tr>)}</tbody></table>
  </div>;
}

export const f0 = (v: number) => v.toFixed(0), f1 = (v: number) => v.toFixed(1), f2 = (v: number) => v.toFixed(2), f3 = (v: number) => v.toFixed(3);
export const fSigned0 = (v: number) => (v >= 0 ? "+" : "") + v.toFixed(0);
