# Class page for QR attendance and quizzes

Runs on Cloudflare Workers with one SQLite Durable Object. Setup and daily use are in **Parts 7 and 8** of the main
`README.md` one folder up.

- Worker name: `qr-attendance`
- Secret to add after the first deploy: `TEACHER_PASSCODE` (at least 8 characters)
- Local run: `npm ci`, put `TEACHER_PASSCODE=...` in `.dev.vars`, then `npm run dev`
