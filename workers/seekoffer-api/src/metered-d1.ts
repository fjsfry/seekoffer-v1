import { ApiError } from './auth.ts';
import { createReadBudget, type ReadBudgetConfig } from './d1-read-budget.ts';

export function meterDatabase(
  db: D1Database,
  usage: { queries: number; rowsRead: number; rowsWritten: number },
  config: ReadBudgetConfig = {}
) {
  const originals = new WeakMap<object, { statement: D1PreparedStatement; sql: string }>();
  const record = (result: D1Result) => {
    usage.queries++;
    usage.rowsRead += Number(result.meta?.rows_read || 0);
    usage.rowsWritten += Number(result.meta?.rows_written || 0);
  };
  const budget = createReadBudget(db, config, record);
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const all = async () => (await budget([sql], async () => [await statement.all()]))[0];
    const wrapped = {
      bind(...args: unknown[]): D1PreparedStatement {
        return wrap(statement.bind(...args), sql);
      },
      all,
      async run() {
        return (await budget([sql], async () => [await statement.run()]))[0];
      },
      async first(column?: string) {
        const result = await all();
        const row = result.results[0] as Record<string, unknown> | undefined;
        return column ? (row?.[column] ?? null) : (row ?? null);
      }
    };
    originals.set(wrapped, { statement, sql });
    return wrapped as unknown as D1PreparedStatement;
  };
  return {
    prepare(sql: string) {
      return wrap(db.prepare(sql), sql);
    },
    async batch(statements: D1PreparedStatement[]) {
      const raw = statements.map((s) => {
        const original = originals.get(s);
        if (!original) throw new ApiError(503, 'FOREIGN_BATCH_STATEMENT');
        return original;
      });
      return budget(
        raw.map((s) => s.sql),
        () => db.batch(raw.map((s) => s.statement))
      );
    }
  } as unknown as D1Database;
}
