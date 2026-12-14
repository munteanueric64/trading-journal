import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

/** How a field is stored. `json` holds arrays/objects as text, `bool` as 0/1. */
export type ColumnType = 'text' | 'real' | 'int' | 'bool' | 'json' | 'blob';

export interface Column {
  /** Property name in the app (camelCase). */
  field: string;
  /** Column name in SQLite (snake_case). */
  column: string;
  type: ColumnType;
}

export interface TableSpec {
  name: string;
  /** Field of the primary key. */
  key: string;
  columns: Column[];
  /** Fields to index (one index per entry; several fields = composite index). */
  indexes?: string[][];
  /** Fields that must be unique. */
  unique?: string[];
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Shorthand: `col('startingBalance', 'real')` → column `starting_balance`. */
export function col(field: string, type: ColumnType): Column {
  return { field, column: snake(field), type };
}

const SQL_TYPE: Record<ColumnType, string> = {
  text: 'TEXT',
  real: 'REAL',
  int: 'INTEGER',
  bool: 'INTEGER',
  json: 'TEXT',
  blob: 'BLOB',
};

/** `CREATE TABLE` and `CREATE INDEX` statements of a table. */
export function tableDdl(spec: TableSpec): string {
  const cols = spec.columns.map((c) => {
    const pk = c.field === spec.key ? ' PRIMARY KEY' : '';
    const unique = spec.unique?.includes(c.field) ? ' UNIQUE COLLATE NOCASE' : '';
    return `  ${c.column} ${SQL_TYPE[c.type]}${pk}${unique}`;
  });
  const statements = [`CREATE TABLE IF NOT EXISTS ${spec.name} (\n${cols.join(',\n')}\n);`];
  for (const fields of spec.indexes ?? []) {
    const columns = fields.map((f) => columnOf(spec, f).column);
    statements.push(
      `CREATE INDEX IF NOT EXISTS ix_${spec.name}_${columns.join('_')} ON ${spec.name} (${columns.join(', ')});`,
    );
  }
  return statements.join('\n');
}

function columnOf(spec: TableSpec, field: string): Column {
  const c = spec.columns.find((x) => x.field === field);
  if (!c) throw new Error(`${spec.name} has no field ${field}`);
  return c;
}

function encode(c: Column, value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  switch (c.type) {
    case 'json':
      return JSON.stringify(value);
    case 'bool':
      return value ? 1 : 0;
    case 'blob':
      return value as Uint8Array;
    case 'int':
    case 'real':
      return value as number;
    case 'text':
      return String(value);
  }
}

function decode(c: Column, value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  switch (c.type) {
    case 'json':
      return JSON.parse(value as string);
    case 'bool':
      return value === 1 || value === 1n;
    case 'int':
    case 'real':
      return typeof value === 'bigint' ? Number(value) : value;
    default:
      return value;
  }
}

/**
 * Typed access to one table. Rows are plain objects with the app's field names; `undefined`
 * fields are stored as NULL and NULL columns are left out when reading.
 */
export class Table<T extends object> {
  private readonly keyColumn: string;
  private readonly insertSql: string;
  private readonly upsertSql: string;

  constructor(
    private readonly db: DatabaseSync,
    readonly spec: TableSpec,
  ) {
    this.keyColumn = columnOf(spec, spec.key).column;
    const names = spec.columns.map((c) => c.column).join(', ');
    const params = spec.columns.map(() => '?').join(', ');
    this.insertSql = `INSERT INTO ${spec.name} (${names}) VALUES (${params})`;
    this.upsertSql = `INSERT OR REPLACE INTO ${spec.name} (${names}) VALUES (${params})`;
  }

  private toParams(row: T): SQLInputValue[] {
    const r = row as Record<string, unknown>;
    return this.spec.columns.map((c) => encode(c, r[c.field]));
  }

  private fromRow(raw: Record<string, unknown>): T {
    const out: Record<string, unknown> = {};
    for (const c of this.spec.columns) {
      const v = decode(c, raw[c.column]);
      if (v !== undefined) out[c.field] = v;
    }
    return out as T;
  }

  private select(where = '', params: SQLInputValue[] = [], order = ''): T[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.spec.name} ${where} ${order}`)
      .all(...params) as Record<string, unknown>[];
    return rows.map((r) => this.fromRow(r));
  }

  private orderBy(field: string | undefined): string {
    return field ? `ORDER BY ${columnOf(this.spec, field).column}` : '';
  }

  all(orderField?: string): T[] {
    return this.select('', [], this.orderBy(orderField));
  }

  get(key: string): T | undefined {
    return this.select(`WHERE ${this.keyColumn} = ?`, [key])[0];
  }

  /** Rows whose `field` equals `value` (or is NULL when value is undefined). */
  where(field: string, value: unknown, orderField?: string): T[] {
    const c = columnOf(this.spec, field);
    if (value === undefined)
      return this.select(`WHERE ${c.column} IS NULL`, [], this.orderBy(orderField));
    return this.select(`WHERE ${c.column} = ?`, [encode(c, value)], this.orderBy(orderField));
  }

  whereIn(field: string, values: readonly unknown[]): T[] {
    if (values.length === 0) return [];
    const c = columnOf(this.spec, field);
    const out: T[] = [];
    // SQLite limits the number of parameters per statement.
    for (let i = 0; i < values.length; i += 500) {
      const chunk = values.slice(i, i + 500);
      out.push(
        ...this.select(
          `WHERE ${c.column} IN (${chunk.map(() => '?').join(', ')})`,
          chunk.map((v) => encode(c, v)),
        ),
      );
    }
    return out;
  }

  /** Rows for the given keys, in the same order (undefined where missing). */
  getMany(keys: readonly string[]): (T | undefined)[] {
    const found = new Map(
      this.whereIn(this.spec.key, keys).map((r) => [
        String((r as Record<string, unknown>)[this.spec.key]),
        r,
      ]),
    );
    return keys.map((k) => found.get(k));
  }

  count(): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS n FROM ${this.spec.name}`).get() as {
      n: number;
    };
    return Number(row.n);
  }

  /** Inserts; fails when the key exists. */
  insert(row: T): void {
    this.db.prepare(this.insertSql).run(...this.toParams(row));
  }

  insertMany(rows: readonly T[]): void {
    const stmt = this.db.prepare(this.insertSql);
    for (const row of rows) stmt.run(...this.toParams(row));
  }

  /** Inserts or replaces by key. */
  put(row: T): void {
    this.db.prepare(this.upsertSql).run(...this.toParams(row));
  }

  putMany(rows: readonly T[]): void {
    const stmt = this.db.prepare(this.upsertSql);
    for (const row of rows) stmt.run(...this.toParams(row));
  }

  delete(key: string): void {
    this.db.prepare(`DELETE FROM ${this.spec.name} WHERE ${this.keyColumn} = ?`).run(key);
  }

  deleteWhere(field: string, value: unknown): void {
    const c = columnOf(this.spec, field);
    this.db.prepare(`DELETE FROM ${this.spec.name} WHERE ${c.column} = ?`).run(encode(c, value));
  }

  deleteWhereIn(field: string, values: readonly unknown[]): void {
    const c = columnOf(this.spec, field);
    for (let i = 0; i < values.length; i += 500) {
      const chunk = values.slice(i, i + 500);
      this.db
        .prepare(
          `DELETE FROM ${this.spec.name} WHERE ${c.column} IN (${chunk.map(() => '?').join(', ')})`,
        )
        .run(...chunk.map((v) => encode(c, v)));
    }
  }

  clear(): void {
    this.db.prepare(`DELETE FROM ${this.spec.name}`).run();
  }
}
