type ScopePage = { data: string[] | null; error: { message: string } | null };

/** Read the server's cycle-safe, clone-excluding scope without the Data API row cap. */
export async function readReviewerScopePages(
  readPage: (from: number, to: number) => PromiseLike<ScopePage>,
): Promise<string[]> {
  const ids = new Set<string>();
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await readPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    for (const id of data ?? []) ids.add(id);
    if (!data || data.length < pageSize) return [...ids];
  }
}

/** What a reviewer may see: their network plus their own requests. */
export const reviewerViewScope = (network: string[], reviewerId: string) => [...new Set([...network, reviewerId])];
/** What a reviewer may approve or reject: their network only, never their own request. */
export const reviewerDecideScope = (network: string[], reviewerId: string) => network.filter(id => id !== reviewerId);
