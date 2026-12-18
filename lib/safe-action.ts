// Server actions in a production build hide the message of anything they throw.
// A person who types a wrong date would see "An error occurred in the Server Components render".
// So forms use actions that RETURN a failure instead, and the form shows its message.
// Safe to import from client code: no database, no server-only modules.

export type ActionFailure = { actionFailed: true; error: string };

export function isActionFailure(value: unknown): value is ActionFailure {
  return typeof value === "object" && value !== null && (value as { actionFailed?: unknown }).actionFailed === true && typeof (value as { error?: unknown }).error === "string";
}

const GENERIC = "Something went wrong on our side. Try again, and tell the system admin if it keeps happening.";
const INTERNAL = /SQLITE|libsql|LibsqlError|Failed query|ECONN|ETIMEDOUT|ENOTFOUND|fetch failed|UND_ERR|syntax error/i;

function isNextControlFlow(error: unknown) {
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest?: unknown }).digest) : "";
  return digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND") || digest.startsWith("NEXT_HTTP_ERROR_FALLBACK");
}

/** The message a person may read. Our own checks say it plainly; database and network errors do not leak. */
export function readableError(error: unknown): string {
  if (typeof error === "object" && error !== null && (error as { name?: unknown }).name === "ZodError") {
    const first = (error as { issues?: { message?: string }[] }).issues?.[0]?.message;
    return first || "Check the form.";
  }
  if (error instanceof Error && error.message && !INTERNAL.test(error.message)) return error.message;
  return GENERIC;
}

export function safeAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R | ActionFailure> {
  return async (...args: A) => {
    try {
      return await fn(...args);
    } catch (error) {
      if (isNextControlFlow(error)) throw error;
      console.error("[action failed]", error);
      return { actionFailed: true, error: readableError(error) };
    }
  };
}

/** For client code that wants the old throw-on-failure behaviour: `await unwrap(action(form))`. */
export async function unwrap<T>(pending: Promise<T | ActionFailure>): Promise<T> {
  const result = await pending;
  if (isActionFailure(result)) throw new Error(result.error);
  return result;
}
