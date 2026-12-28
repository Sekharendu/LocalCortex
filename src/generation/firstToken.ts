/**
 * Waits for the first token, then returns the same stream with nothing lost. Rejects if the
 * stream fails before it, so the caller can still answer with a real error status.
 */
export async function afterFirstToken(tokens: AsyncGenerator<string>): Promise<AsyncGenerator<string>> {
  const first = await tokens.next();
  return (async function* () {
    try {
      if (first.done) return;
      yield first.value;
      yield* tokens;
    } finally {
      // Stopped at the first token: close the source, which drops its connection.
      await tokens.return(undefined);
    }
  })();
}
