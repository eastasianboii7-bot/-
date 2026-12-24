import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per ranking snapshot. The newest row per board is what the page
// shows; the previous row gives rank-change arrows. Payload is the board's
// top-10 entries (plus highlight / club note) as JSON.
export const boardSnapshots = sqliteTable("board_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  board: text("board", { enum: ["models", "agents"] }).notNull(),
  payload: text("payload").notNull(),
  asOf: text("as_of").notNull(),
  sourceName: text("source_name").notNull(),
  sourceUrl: text("source_url").notNull(),
  methodology: text("methodology").notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
