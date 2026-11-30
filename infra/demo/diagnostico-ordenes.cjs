const { Client } = require(require.resolve('pg', { paths: [process.cwd()] }));

(async () => {
  const db = new Client({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: 'postgres',
  });
  await db.connect();
  try {
    console.log(
      JSON.stringify(
        (
          await db.query(`
      SELECT datname, state, wait_event_type, wait_event, left(query,180) AS query, count(*)
      FROM pg_stat_activity WHERE datname IN ('db_ordenes','db_caja_1','db_caja_2')
      GROUP BY datname,state,wait_event_type,wait_event,left(query,180)
      ORDER BY datname,count(*) DESC
    `)
        ).rows,
      ),
    );
    console.log(
      JSON.stringify(
        (
          await db.query(`
      SELECT a.datname,l.locktype,l.mode,l.granted,count(*)
      FROM pg_locks l JOIN pg_stat_activity a USING(pid)
      WHERE a.datname='db_ordenes' GROUP BY a.datname,l.locktype,l.mode,l.granted
    `)
        ).rows,
      ),
    );
  } finally {
    await db.end();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
