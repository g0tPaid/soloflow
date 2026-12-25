import type { PaginatedResult } from '@/lib/api';

/** Hard stop so a picker cannot request forever if a page count is wrong. */
export const MAX_LIST_PAGES = 20;
export const LIST_PAGE_SIZE = 100;
/** Pages requested at once after the first, small enough not to crowd the API. */
const PAGES_AT_ONCE = 4;

/**
 * Follow page links until the API reports every row, or until MAX_LIST_PAGES.
 * Callers can tell the user when `truncated` is set.
 */
export async function loadAllPages<T>(
  fetchPage: (page: number, limit: number) => Promise<PaginatedResult<T>>,
  options?: { pageSize?: number; maxPages?: number },
): Promise<PaginatedResult<T> & { truncated: boolean }> {
  const pageSize = options?.pageSize ?? LIST_PAGE_SIZE;
  const maxPages = options?.maxPages ?? MAX_LIST_PAGES;
  const rows: T[] = [];
  let total = 0;
  let page = 1;

  let done = false;
  while (!done && page <= maxPages) {
    // The first page reports the total, so the rest can be requested together.
    const lastPage = page === 1 ? 1 : Math.min(maxPages, Math.max(page, Math.ceil(total / pageSize)));
    const count = Math.min(PAGES_AT_ONCE, lastPage - page + 1);
    const start = page;
    const results = await Promise.all(
      Array.from({ length: count }, (_, index) => fetchPage(start + index, pageSize)),
    );
    for (const result of results) {
      total = result.pagination.total;
      rows.push(...result.data);
      if (result.data.length < pageSize || rows.length >= total) {
        done = true;
        break;
      }
    }
    page += count;
  }

  return {
    data: rows,
    truncated: rows.length < total,
    pagination: {
      page: 1,
      limit: Math.max(rows.length, 1),
      total,
      totalPages: 1,
    },
  };
}
