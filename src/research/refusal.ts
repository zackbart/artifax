export class DatabaseRefusal extends Error {}

export type Outcome<A> =
  { readonly ok: true; readonly value: A } | { readonly ok: false; readonly message: string };

const CODE = /: SQLITE_[A-Z_]+$/;
const ASKED_WRONG = /SQLITE_(ERROR|CONSTRAINT|MISMATCH|AUTH|RANGE|TOOBIG|NOMEM|FULL)/;

export const outcomeOf = <A>(run: () => A): Outcome<A> => {
  try {
    return { ok: true, value: run() };
  } catch (error) {
    if (error instanceof DatabaseRefusal) return { ok: false, message: error.message };
    if (error instanceof Error && ASKED_WRONG.test(error.message)) {
      return { ok: false, message: `The database said: ${error.message.replace(CODE, "")}` };
    }
    throw error;
  }
};
