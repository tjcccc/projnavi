// Only use for independent, repeatable reads. Report failures in input order.
export async function* orderedBatches<T, R>(
  items: T[],
  work: (item: T, slot: number) => Promise<R>,
): AsyncGenerator<[T, PromiseSettledResult<R>]> {
  let limit = 64;
  for (let offset = 0; offset < items.length; ) {
    const batch = items.slice(offset, offset + limit);
    const results = await Promise.allSettled(batch.map(work));
    // All handles are closed now. Retry this batch serially on constrained hosts.
    if (limit > 1 && results.some(isDescriptorLimit)) {
      limit = 1;
      continue;
    }
    for (const [index, item] of batch.entries()) {
      yield [item, results[index]!];
    }
    offset += batch.length;
  }
}

function isDescriptorLimit(result: PromiseSettledResult<unknown>): boolean {
  return result.status === 'rejected' && (result.reason?.code === 'EMFILE' || result.reason?.code === 'ENFILE');
}
