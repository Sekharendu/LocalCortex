// node:sqlite ships with Node 26 (.nvmrc), but @types/node here is 20 and has no typings for it.
// Only what tests/helpers/memorySql.ts uses.
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    prepare(sql: string): { all(...params: unknown[]): unknown[] };
    close(): void;
  }
}
