import type { Pool } from "pg";

/** Connectivity only. Neither customer data nor credentials leave the driver. */
export async function probeDatabase(pool: Pick<Pool, "query">): Promise<void> {
  await pool.query("select 1");
}
