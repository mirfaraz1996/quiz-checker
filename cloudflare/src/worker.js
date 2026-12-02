import { DurableObject } from 'cloudflare:workers';
import { createApp } from './app.js';

/**
 * One object holds the whole school's data in its own small database, so
 * check-ins are handled one at a time and two phones can never clash.
 */
export class Attendance extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.handle = createApp({
      // Photos are stored as they are; the database wants their bytes in a buffer of their own.
      query: (sql, ...values) =>
        ctx.storage.sql.exec(sql, ...values.map((v) => (v instanceof Uint8Array ? v.slice().buffer : v))).toArray(),
      transaction: (run) => ctx.storage.transactionSync(run),
      passcode: () => env.TEACHER_PASSCODE,
    });
  }

  fetch(request) {
    return this.handle(request);
  }
}

export default {
  // Files in public/ are served by Cloudflare before this runs.
  fetch(request, env) {
    if (new URL(request.url).pathname.startsWith('/api/')) return env.ATTENDANCE.getByName('school').fetch(request);
    return new Response('Not found', { status: 404 });
  },
};
