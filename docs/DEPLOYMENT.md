# Deploying FlowSuite (free tier, about 20 minutes)

FlowSuite deploys as **one web service** (API + web app in one container, `Dockerfile.deploy`) plus a free **MongoDB Atlas** database. Render hosts the service. Railway or Fly.io work the same way: point them at `Dockerfile.deploy`.

## 1. Create the database (MongoDB Atlas)
1. Sign up at mongodb.com/atlas and create a free **M0** cluster (pick the region nearest your users, for example Mumbai).
2. **Database Access** → add a user with a password. Use letters and digits only, so the password needs no URL-encoding.
3. **Network Access** → add `0.0.0.0/0` (allow from anywhere). Render's free tier has no fixed IP. The password protects the database.
4. **Connect → Drivers** → copy the connection string. It looks like `mongodb+srv://USER:PASSWORD@cluster0.xxxx.mongodb.net/flowsuite?retryWrites=true&w=majority`. Make sure `/flowsuite` (the database name) sits before the `?`.

## 2. Put the code on GitHub
```bash
cd ~/Documents/flowsuite
git status                     # .env must NOT be listed
git remote add origin https://github.com/<you>/flowsuite.git
git push -u origin main
```
The repo can be private. Render can read private repos once you connect your GitHub account.

## 3. Create the service on Render
1. render.com → **New → Blueprint** → pick your repo. Render reads `render.yaml`.
2. It asks for two values:
   - `MONGO_URI`: the Atlas string from step 1.
   - `APP_URL`: type `https://flowsuite.onrender.com` for now. You fix it in step 4.
3. Click **Apply**. The first build takes 5 to 8 minutes.

## 4. Set the real URL
When the deploy finishes, Render shows your address (for example `https://flowsuite-ab12.onrender.com`).
**Environment → APP_URL** → paste that exact address (no trailing slash) → save. The service restarts. `APP_URL` is used in email links and for the allowed browser origin, so a wrong value makes sign-in fail with a network error.

## 5. Load the demo data (once)
From your Mac, against the Atlas database:
```bash
cd ~/Documents/flowsuite/server
npm ci
MONGO_URI="<your Atlas string>" JWT_SECRET="any-long-random-string-of-32-plus-characters" NODE_ENV=production npm run seed:demo
```
You should see the demo logins printed. Open your Render URL and sign in with `owner@acme.test` / `Passw0rd!`.

## 6. Verify against the PRD (section 9)
- Open `https://<your-url>/api/docs` for the API documentation, and `/api/health` should say `"status":"ok"`.
- Sign in as `owner@acme.test` and `owner@globex.test` in two private windows. Neither sees the other's data.
- Globex is on Free: invite a 4th person and create a 3rd project to see the limit message, then upgrade with test card `4242 4242 4242 4242`.

## Things to know
- **Free tier sleeps** after about 15 minutes idle. The first visit afterwards takes 30 to 60 seconds. Open the URL a few minutes before a demo.
- **Email:** with no `SMTP_HOST` the app only logs emails, so new sign-ups see a "confirm your email" banner that never completes. The demo accounts are already confirmed. For real delivery add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in Render (Brevo's free plan works).
- **Billing** runs in the built-in sandbox with test cards. For Stripe test mode add `STRIPE_SECRET_KEY` (`sk_test_...`) and `STRIPE_WEBHOOK_SECRET`, with the webhook URL `https://<your-url>/api/billing/webhook` created in the Stripe dashboard (see `STRIPE_TEST_MODE.md`).
- **Demo buttons** on the sign-in page are on by default for evaluators. To hide them, add a build argument `VITE_SHOW_DEMO=false` in Render, or change the default in `Dockerfile.deploy`.
- **Never commit `.env`.** Secrets live in Render's Environment tab. The blueprint generates `JWT_SECRET` for you.

## Troubleshooting
| Symptom | Likely cause |
| --- | --- |
| Build fails at `npm ci` | The lock file and `package.json` disagree: run `npm install` in that folder, commit, push |
| Page loads but sign-in says network error | `APP_URL` is wrong or has a trailing slash |
| `/api/health` says `degraded` | `MONGO_URI` wrong, the Atlas password has special characters, or Network Access is not open |
| Blank page after sign-in | Hard refresh (Cmd+Shift+R). Check the Render logs for the `requestId` of the failing call |
| Everyone signed out after a deploy | `JWT_SECRET` changed. Keep it fixed once set |
