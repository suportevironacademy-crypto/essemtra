import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";

export function useCountUp(target: number, ms = 1200) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Fallback: if rAF is throttled (background tab, hidden preview), still land on the final value.
    const done = window.setTimeout(() => {
      cancelAnimationFrame(raf);
      setV(target);
    }, ms + 150);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
  }, [target, ms]);
  return v;
}

const fmt = (n: number, dec = 0) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });

export function Sparkline({
  data,
  className = "h-10 w-full",
}: {
  data: number[];
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(160);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(Math.max(80, Math.round(el.clientWidth)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 48;
  const max = Math.max(...data),
    min = Math.min(...data);
  const pts = data.map((d, i) => [
    (i / (data.length - 1)) * W,
    H - 4 - ((d - min) / (max - min || 1)) * (H - 10),
  ]);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
  return (
    <div ref={ref} className="min-w-0">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className={`block ${className}`}>
        <defs>
          <linearGradient id={`s${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-primary)" stopOpacity=".45" />
            <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#s${id})`} className="dash-fade" />
        <path
          d={line}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth="1.6"
          pathLength={1}
          className="dash-draw"
        />
      </svg>
    </div>
  );
}

export function Kpi({
  icon: Icon,
  label,
  value,
  prefix = "",
  suffix = "",
  dec = 0,
  delta,
  spark,
  delay = 0,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  dec?: number;
  delta?: number;
  spark?: number[];
  delay?: number;
}) {
  const v = useCountUp(value);
  const up = (delta ?? 0) >= 0;
  return (
    <div
      className="dash-kpi dash-rise relative overflow-hidden rounded-xl border border-border bg-card p-4"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Icon className="h-4 w-4" />
        </span>
        {delta !== undefined && (
          <span
            className={`flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${up ? "bg-chart-2/15 text-chart-2" : "bg-primary/15 text-primary"}`}
          >
            {up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
            {Math.abs(delta)}%
          </span>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{label}</p>
      <p className="font-display text-2xl font-bold tabular-nums">
        {prefix}
        {fmt(v, dec)}
        {suffix}
      </p>
      {spark && (
        <div className="-mx-4 -mb-4 mt-2">
          <Sparkline data={spark} className="h-12 w-full" />
        </div>
      )}
    </div>
  );
}

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export function AreaChart({
  series,
  labels = MONTHS,
  height = 220,
}: {
  series: { name: string; data: number[]; muted?: boolean }[];
  labels?: string[] | undefined;
  height?: number;
}) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setW(Math.max(260, Math.round(el.clientWidth)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const all = series.flatMap((s) => s.data);
  const max = Math.max(...all) * 1.1;
  const n = series[0]?.data.length ?? 1;
  const H = height - 26;
  const path = (d: number[]) => d.map((v, i) => [(i / (n - 1)) * W, H - (v / max) * H]);
  const smooth = (p: number[][]) =>
    p.reduce((acc, pt, i, a) => {
      if (!i) return `M${pt[0]},${pt[1]}`;
      const prev = a[i - 1]!;
      const cx = (prev[0]! + pt[0]!) / 2;
      return `${acc} C${cx},${prev[1]} ${cx},${pt[1]} ${pt[0]},${pt[1]}`;
    }, "");
  return (
    <div ref={ref} className="min-w-0">
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        {series.map((s) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <i
              className={`h-2 w-2 rounded-full ${s.muted ? "bg-muted-foreground" : "bg-primary"}`}
            />
            {s.name}
          </span>
        ))}
      </div>
      <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block w-full">
        <defs>
          <linearGradient id={`a${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-primary)" stopOpacity=".4" />
            <stop offset="1" stopColor="var(--color-primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((g) => (
          <line
            key={g}
            x1="0"
            x2={W}
            y1={H * g}
            y2={H * g}
            stroke="var(--color-border)"
            strokeDasharray="3 5"
          />
        ))}
        {series.map((s) => {
          const d = smooth(path(s.data));
          return (
            <g key={s.name}>
              {!s.muted && (
                <path d={`${d} L${W},${H} L0,${H} Z`} fill={`url(#a${id})`} className="dash-fade" />
              )}
              <path
                d={d}
                fill="none"
                stroke={s.muted ? "var(--color-muted-foreground)" : "var(--color-primary)"}
                strokeWidth={s.muted ? 1.5 : 2.5}
                strokeDasharray={s.muted ? "5 5" : undefined}
                pathLength={s.muted ? undefined : 1}
                className={s.muted ? "dash-fade" : "dash-draw"}
              />
            </g>
          );
        })}
        {series[0] &&
          path(series[0].data).map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="3.5"
              fill="var(--color-card)"
              stroke="var(--color-primary)"
              strokeWidth="2"
              className="dash-pop"
              style={{ animationDelay: `${600 + i * 60}ms` }}
            />
          ))}
        {labels.slice(0, n).map((l, i) => (
          <text
            key={l}
            x={(i / (n - 1)) * W}
            y={H + 20}
            textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
            fontSize="11"
            fill="var(--color-muted-foreground)"
          >
            {l}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function Donut({
  parts,
  center,
  sub,
}: {
  parts: { label: string; v: number }[];
  center: string;
  sub: string;
}) {
  const total = parts.reduce((a, p) => a + p.v, 0);
  const r = 42,
    c = 2 * Math.PI * r;
  const shades = [1, 0.7, 0.45, 0.28, 0.16];
  let acc = 0;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
      <div className="relative h-36 w-36">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-muted)" strokeWidth="11" />
          {parts.map((p, i) => {
            const len = (p.v / total) * c;
            const off = acc;
            acc += len;
            return (
              <circle
                key={p.label}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke="var(--color-primary)"
                strokeOpacity={shades[i] ?? 0.1}
                strokeWidth="11"
                strokeDasharray={`${Math.max(len - 1.5, 0)} ${c}`}
                strokeDashoffset={-off}
                className="dash-fade"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <b className="font-display text-xl">{center}</b>
          <span className="text-[10px] text-muted-foreground">{sub}</span>
        </div>
      </div>
      <ul className="min-w-0 space-y-2 text-sm">
        {parts.map((p, i) => (
          <li key={p.label} className="flex items-center gap-2">
            <i
              className="h-2.5 w-2.5 shrink-0 rounded-sm bg-primary"
              style={{ opacity: shades[i] ?? 0.1 }}
            />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <b className="tabular-nums">{Math.round((p.v / total) * 100)}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Bars({ data, labels }: { data: number[]; labels: string[] }) {
  const max = Math.max(...data);
  return (
    <div className="flex h-40 items-end gap-2">
      {data.map((d, i) => (
        <div key={i} className="group flex h-full flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[10px] font-semibold text-muted-foreground opacity-0 transition group-hover:opacity-100">
            {d}
          </span>
          <div
            className="dash-grow w-full rounded-t-md bg-gradient-to-t from-primary/40 to-primary"
            style={{ height: `${(d / max) * 100}%`, animationDelay: `${i * 70}ms` }}
          />
          <span className="text-[10px] text-muted-foreground">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function Heatmap({
  rows,
  cols,
  data,
}: {
  rows: string[];
  cols: string[];
  data: number[][];
}) {
  return (
    <div className="overflow-x-auto">
      <div
        className="grid min-w-[420px] gap-1"
        style={{ gridTemplateColumns: `48px repeat(${cols.length}, minmax(0,1fr))` }}
      >
        <span />
        {cols.map((c) => (
          <span key={c} className="text-center text-[10px] text-muted-foreground">
            {c}
          </span>
        ))}
        {rows.map((r, i) => (
          <div key={r} className="contents">
            <span className="text-[11px] text-muted-foreground">{r}</span>
            {cols.map((c, j) => (
              <span
                key={c}
                title={`${data[i]?.[j] ?? 0} alunos`}
                className="dash-pop h-6 rounded"
                style={{
                  background: `color-mix(in oklab, var(--color-primary) ${Math.round(8 + (data[i]?.[j] ?? 0) * 0.9)}%, transparent)`,
                  animationDelay: `${(i + j) * 30}ms`,
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Card({
  title,
  sub,
  right,
  children,
  className = "",
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`dash-rise min-w-0 rounded-xl border border-border bg-card p-5 ${className}`}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-semibold">{title}</h3>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function LiveDot() {
  return (
    <span className="relative flex h-2 w-2">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-75" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
    </span>
  );
}
