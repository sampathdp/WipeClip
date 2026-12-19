import Link from "next/link";
import type { ToolContent } from "@/i18n/tool-content";
import { localeHref, type Lang } from "@/lib/i18n";

const HEADING = "font-display text-2xl font-extrabold tracking-tight sm:text-3xl text-foreground";

/** Comparison table, use cases and limitations of a tool page. */
export default function ToolDetails({
  content,
  lang,
}: {
  content: Pick<ToolContent, "compare" | "useCases" | "limits" | "next">;
  lang: Lang;
}) {
  const { compare, useCases, limits, next } = content;
  return (
    <section className="py-12">
      <div className="mx-auto max-w-3xl space-y-12 px-6">
        <div>
          <h2 className={HEADING}>{compare.title}</h2>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-border/80" tabIndex={0}>
            <table className="w-full min-w-[34rem] text-left text-sm">
              <thead className="bg-surface-2">
                <tr>
                  {compare.head.map((h) => (
                    <th key={h} scope="col" className="p-4 font-semibold text-foreground">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {compare.rows.map(([method, ...cells]) => (
                  <tr key={method} className="border-t border-border/60 align-top">
                    <th scope="row" className="p-4 font-semibold text-foreground">
                      {method}
                    </th>
                    {cells.map((cell) => (
                      <td key={cell} className="p-4 text-muted">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div>
          <h2 className={HEADING}>{useCases.title}</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {useCases.items.map((item) => (
              <li key={item.title} className="glass-card rounded-2xl border border-border/80 p-5">
                <h3 className="font-semibold text-foreground">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{item.text}</p>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className={HEADING}>{limits.title}</h2>
          <ul className="mt-6 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted">
            {limits.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-6 text-sm text-muted">
            {next.text}{" "}
            <Link href={localeHref(lang, next.path)} className="font-semibold text-cyan-700 underline underline-offset-2 dark:text-cyan-400">
              {next.label}
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
