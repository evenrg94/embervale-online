# Embervale Online: Supabase setup for real accounts and the admin portal

Project: https://weqhkwrqthnkaodjbzuf.supabase.co. The site is https://evenrg94.github.io/embervale-online/

Do these steps once, in this order, in the Supabase dashboard.

## 1. Run the SQL
1. Open **SQL Editor**, then **New query**.
2. Paste all of `supabase/schema_v2.sql` and press **Run**. It should finish with "Success. No rows returned".
   - You can run it again at any time; nothing is lost. `schema.sql` (the `characters` table) must already exist, which it does on the live project.
   - It adds: `profiles` (roles), `character_history` (the last 20 copies of each hero, kept by a trigger), `events` (telemetry), `bug_reports`, `game_knobs` (live tuning), `admin_actions` (a log of what staff did), and the admin functions.
3. Check: **Table Editor** shows the new tables, and `profiles` has a row for every existing user.

## 1b. Run schema_v3.sql (one device at a time + safe saves)
1. In the SQL Editor, run all of `supabase/schema_v3.sql`, after v2. It is safe to run again.
2. **Database → Publications → supabase_realtime**: check that `account_sessions` is on. The SQL adds it; this is only a check.
3. What changes:
   - Each account (guests included) can save from only one tab at a time. Opening the game on another device takes over, and the first device shows "You signed in on another device".
   - Saves go through `save_character`, which refuses older or diverged copies.
   - Old cached game builds can't overwrite saves for accounts that have used the new build.
   - The JS works before the SQL is run (it falls back to the old saves), so the order of deploy and SQL doesn't matter.

## 1c. Run schema_v4.sql at the v0.10.0 release (Warfront honor + leaderboards)
1. In the SQL Editor, run `supabase/schema_v4.sql` after v3. It is safe to run again.
2. It adds `honor_totals`, `honor_weekly`, `honor_log`, three caps in `game_knobs` (honorMaxPerMatch 150, honorMatchesPerMinute 4, honorPerHour 2500), and these functions: `submit_honor`, `honor_leaderboard` (public, also for players who aren't signed in), `my_honor`, and the admin functions `admin_honor_board` and `admin_honor_reset`.
3. The admin portal **Leaderboards** tab shows each bracket for this week, last week or all time, with player emails, a Reset button per hero (logged) and the latest submissions.

## 1d. Later files (each after the previous one; all safe to re-run)
- `schema_v5.sql` connection-test reports · `schema_v6.sql` mail · `schema_v7.sql` legendary mercenaries · `schema_v8.sql` mail recipient picker · `schema_v9_lv60.sql` PvP brackets 5-6 (Lv36-47, Lv48-60).
- `schema_v10.sql` (v0.19.7) admin dashboards: version filter, telemetry health, drops by source / weapon type / level band, deaths by monster and auto-play, raid / Colosseum / encounter runs, the Progression tab and the level / gear score / raid / Colosseum leaderboards. Read-only functions and one index; no table changes. Until it is run the admin portal shows the older, simpler views with a banner.

## 2. Authentication → URL Configuration
- **Site URL**: `https://evenrg94.github.io/embervale-online/`
- **Redirect URLs**: add all of these:
  - `https://evenrg94.github.io/embervale-online/`
  - `https://evenrg94.github.io/embervale-online/index.html`
  - `https://evenrg94.github.io/embervale-online/admin.html`
  - `https://evenrg94.github.io/embervale-online/**` (covers `#reset` and future pages)
  - Optional, for local testing: `http://localhost:8765/**`

Email links (confirm sign-up, reset password) only go to URLs on this list. Otherwise they fall back to the Site URL.

## 3. Authentication → Sign In / Providers
- **Email**: turn it on. Keep **Confirm email** on (the game shows a "check your email" screen and logs the player in when they open the link).
- **Minimum password length**: 8 (the game also asks for 8).
- **Allow anonymous sign-ins**: leave it **on** for now. The game no longer makes new guests, but players from the earlier build (including the owner's "Bane") still have a guest session. **Create account** upgrades that session in place (same user id, so the heroes stay). Turn it off only after those players have moved over. The admin portal hides guest accounts unless you tick "Include old anonymous accounts".
- Leave **Secure password change** off. If you turn it on, "Change password" in the game will fail for sessions older than 24 hours.

## 4. Emails (Authentication → Emails)
- The built-in Supabase mailer only sends about **2 emails per hour** for the whole project, and only for testing. Before real players arrive, set up **SMTP Settings** (for example Resend, Brevo, Postmark or SendGrid; most have a free tier). Then raise the email rate limit under **Authentication → Rate Limits**.
- Guest upgrades use the **Change email address** template (the link returns with `type=email_change`, and the game then asks for a password). Make sure that template is enabled and says something like "Confirm your Embervale account".
- Optional: edit the **Confirm signup** and **Reset password** templates (subject "Embervale Online: confirm your email" and so on). Keep `{{ .ConfirmationURL }}` in the link.

## 5. The owner account
- The SQL makes **evengarcia8@gmail.com** the **owner**:
  - If that account already exists, it is made owner when you run the SQL.
  - If it signs up later, the sign-up trigger makes it owner automatically.
- Staff powers only work once that email is **confirmed**. Sign up in the game, open the confirmation email, then open `https://evenrg94.github.io/embervale-online/admin.html` and sign in with the same email and password.
- Mods: in the admin portal, open a player and press **Make mod** (owner only). Mods can see everything, give temporary passwords to players (not to mods or the owner), restore saves, triage bugs and change tuning. Only the owner can add or remove mods.
- To change the owner's email later, edit `public.owner_email()` in the SQL, run it again, and set the role in the `profiles` table.

## 6. Check that it works
1. Open the game in a private window. You should see the Log in / Create account screen.
2. Create an account. Open the confirmation email. You come back logged in.
3. Play for a minute, then open **admin.html**:
   - **Players**: you appear in the list, with your hero.
   - **Live stats**: shows a login event.
4. Use **Forgot password?** and check that the email link opens the game on the "Choose a new password" screen.

## Notes
- Telemetry is kept for 180 days. Old rows are removed now and then when the Live stats tab loads.
- Save history keeps a copy at most every 10 minutes of play (and after level-ups, deletes and restores), up to 20 per hero. Deleted heroes can be restored from **Players → Deleted heroes**.
- **Restore** bumps the save's `savedAt`, so the restored copy wins the next time the player opens the game. Ask the player to go back to the hero screen first. Otherwise, a save from their running game can overwrite the restore.
- **Temporary password** also marks the email as confirmed. The player is signed out everywhere and must choose a new password after signing in with it.
