// Tries a mutation up to 4 times, a random moment apart, for actions. The server retries a write
// conflict itself, but in a rush of pictures that can run out, and a job that fails for it uses up
// the AI's second try. Only for mutations that are safe to repeat.
export async function again<T>(mutation: () => Promise<T>): Promise<T> {
  for (let tried = 1; tried < 4; tried++) {
    try {
      return await mutation();
    } catch {
      await new Promise(done => setTimeout(done, Math.random() * 500 * tried));
    }
  }
  return mutation();
}
