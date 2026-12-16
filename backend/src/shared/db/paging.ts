/**
 * One way to page and search every admin list (same rules as HunarHubApp `admin/paging.ts`):
 * at most PAGE_SIZE rows, search in the database, ONE aggregation per page ($facet: rows + total),
 * a page past the end moves to the last page, `perRow` stages run on the page's rows only.
 * searchStage: every word must appear in one of the fields, case-insensitive, escaped.
 */
import type { Model, PipelineStage } from "mongoose";
import { escapeRegex } from "../utils/regex.js";

export const PAGE_SIZE = 10;

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** Search text as people type it: trimmed, at most 100 characters. */
export const cleanSearch = (q?: string | null) => (q ?? "").trim().replace(/\s+/g, " ").slice(0, 100);

export const searchMatch = (q: string | undefined | null, fields: string[]): Record<string, unknown> | null => {
  const words = cleanSearch(q).split(" ").filter(Boolean).slice(0, 8);
  if (!words.length) return null;
  return { $and: words.map((word) => ({ $or: fields.map((field) => ({ [field]: { $regex: escapeRegex(word), $options: "i" } })) })) };
};

export const searchStage = (q: string | undefined | null, fields: string[]): PipelineStage.Match | null => {
  const match = searchMatch(q, fields);
  return match ? { $match: match } : null;
};

export const pageNumber = (page?: number | string | null) => {
  const n = Math.floor(Number(page));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 100_000) : 1;
};

export async function aggregatePage<T>(
  model: Model<any>,
  options: {
    filter: PipelineStage[];
    sort: Record<string, 1 | -1>;
    page?: number | string | null;
    perRow?: PipelineStage.FacetPipelineStage[];
    pageSize?: number;
  }
): Promise<Paged<T>> {
  const pageSize = options.pageSize ?? PAGE_SIZE;
  const run = async (page: number) => {
    const [result] = await model.aggregate<{ rows: T[]; total: { n: number }[] }>([
      ...options.filter,
      {
        $facet: {
          rows: [{ $sort: options.sort }, { $skip: (page - 1) * pageSize }, { $limit: pageSize }, ...(options.perRow ?? [])],
          total: [{ $count: "n" }],
        },
      },
    ]);
    return { rows: result?.rows ?? [], total: result?.total[0]?.n ?? 0 };
  };
  let page = pageNumber(options.page);
  let { rows, total } = await run(page);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (page > totalPages) {
    page = totalPages;
    ({ rows, total } = await run(page));
  }
  return { items: rows, total, page, pageSize, totalPages };
}

/** A CSV cell: quoted when needed, and a leading = + - @ made harmless (CSV injection). */
export const csvCell = (value: unknown) => {
  const text = value === undefined || value === null ? "" : value instanceof Date ? value.toISOString() : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
