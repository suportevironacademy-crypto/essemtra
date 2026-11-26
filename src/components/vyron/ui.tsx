import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export const btnPrimary =
  "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow hover:text-primary-foreground";
export const btnOutline =
  "rounded-lg border border-border bg-secondary px-4 py-2 text-sm hover:bg-muted";

export function Bar({ v, className = "h-1.5" }: { v: number; className?: string }) {
  return (
    <div className={`w-full overflow-hidden rounded-full bg-muted ${className}`}>
      <div className="h-full rounded-full bg-primary" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`dashboard-panel rounded-lg border border-border bg-card p-4 ${className}`}>
      {title && (
        <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <h3 className="min-w-0 text-lg font-semibold">{title}</h3>
          {action && (
            <Button
              variant="ghost"
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {action} <ArrowRight className="h-3 w-3" />
            </Button>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export function Ring({
  v,
  size = "h-24 w-24",
  text = "text-xl",
}: {
  v: number;
  size?: string;
  text?: string;
}) {
  const r = 40,
    c = 2 * Math.PI * r;
  return (
    <div className={`level-ring relative shrink-0 ${size}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} className="fill-none stroke-muted" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="fill-none stroke-primary"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v / 100)}
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-display font-bold ${text}`}
      >
        {v}%
      </span>
    </div>
  );
}

export function PageHead({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="academy-page-head mb-4 grid min-w-0 gap-3 sm:flex sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted-foreground">{sub}</p>}
      </div>
      {children && <div className="flex min-w-0 flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="dash-kpi dash-rise rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

const tagStyles: Record<string, string> = {
  live: "bg-primary text-primary-foreground",
  ok: "border border-border text-chart-2",
  muted: "border border-border text-muted-foreground",
  warn: "border border-border text-chart-4",
};
export function Tag({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: keyof typeof tagStyles | string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${tagStyles[tone] ?? tagStyles["muted"]}`}
    >
      {children}
    </span>
  );
}

export function Tabs({
  items,
  value,
  onChange,
}: {
  items: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="course-tabs flex w-fit max-w-full overflow-x-auto rounded-full border border-border bg-card p-0.5">
      {items.map((t) => (
        <Button
          variant="ghost"
          key={t}
          onClick={() => onChange(t)}
          className={`rounded-md px-4 py-1.5 text-sm ${value === t ? "bg-primary font-semibold text-primary-foreground hover:bg-primary hover:text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
        >
          {t}
        </Button>
      ))}
    </div>
  );
}

export function Select({ label, options }: { label: string; options: string[] }) {
  return (
    <label className="block text-xs text-muted-foreground">
      {label}
      <select className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring">
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

export function Field({
  label,
  value,
  type = "text",
}: {
  label: string;
  value?: string | undefined;
  type?: string;
}) {
  return (
    <label className="block text-xs text-muted-foreground">
      {label}
      <input
        type={type}
        defaultValue={value}
        className="mt-1 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
      />
    </label>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="academy-table min-w-0 overflow-x-auto rounded-lg border border-border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            {head.map((h) => (
              <th key={h} className="px-4 py-3 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i} className="hover:bg-secondary/40">
              {r.map((c, j) => (
                <td key={j} data-label={head[j]} className="px-4 py-3">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Avatar({
  name,
  img,
  className = "h-9 w-9",
}: {
  name: string;
  img?: string;
  className?: string;
}) {
  if (img) return <img src={img} alt={name} className={`${className} rounded-full object-cover`} />;
  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold`}
    >
      {name
        .split(" ")
        .map((p) => p[0])
        .slice(0, 2)
        .join("")}
    </div>
  );
}

export function MiniChart({ data }: { data: number[] }) {
  const max = Math.max(...data);
  return (
    <div className="flex h-36 items-end gap-2">
      {data.map((d, i) => (
        <div key={i} className="flex flex-1 flex-col items-center gap-1">
          <div
            className="dash-grow w-full rounded-t-md bg-gradient-to-t from-primary/40 to-primary"
            style={{ height: `${(d / max) * 100}%`, animationDelay: `${i * 60}ms` }}
          />
          <span className="text-[10px] text-muted-foreground">
            {
              ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"][
                i
              ]
            }
          </span>
        </div>
      ))}
    </div>
  );
}
