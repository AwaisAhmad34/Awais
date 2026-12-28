# Accord Ledger — Security Hardening, Vercel Firewall & Backup Guide

This guide covers the **manual steps** you should complete in your Vercel, Firebase, and GitHub dashboards to finish the application firewall rollout.

---

## 1. Vercel Firewall / WAF Setup (Step 7)

1. Open your project in the **Vercel Dashboard** → **Firewall** tab.
2. **Enable Bot Protection**:
   - Turn on **Bot Management / Attack Challenge** for suspicious automated traffic on `/api/*`.
3. **Add Custom Rate-Limit Rules**:
   - **Login Guard**: Match Path starts with `/api/auth/` → Action: **Rate Limit** → `30 requests / 15 minutes` per IP.
   - **API Write Guard**: Match Path starts with `/api/` and Method in `POST, PUT, PATCH, DELETE` → Action: **Rate Limit** → `120 requests / 1 minute` per IP.
4. **IP Allow / Block Lists**:
   - Add known abusive IPs to the **Block List** as needed.
   - Optionally restrict `/api/platform/*` to your office/admin IP range using an **Allow Rule** + default **Deny** rule.
5. **Attack Challenge Mode**:
   - Keep **Attack Challenge Mode** ready under **Firewall → Settings** so you can toggle it immediately during a traffic spike.
6. **Verify Security Headers**:
   - After deploying `vercel.json`, visit your app and verify headers (`Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag: noindex, nofollow, noarchive`).

---

## 2. Environment Variables & Secret Rotation (Step 8)

Set these in **Vercel → Settings → Environment Variables** (never commit them to Git; `.env*` is already in `.gitignore`):

| Variable | Purpose |
|---|---|
| `FIREBASE_PROJECT_ID` | Firebase project ID (`gen-lang-client-0191400825`) |
| `FIRESTORE_DATABASE_ID` | Firestore database ID (`ai-studio-b937d821-f2ae-4264-a644-bde55ae65179`) |
| `FIREBASE_CLIENT_EMAIL` | Service account email (Admin SDK mode) |
| `FIREBASE_PRIVATE_KEY` | Service account private key (Admin SDK mode) |
| `BOOTSTRAP_SECRET` | Random 32+ character string for one-time owner bootstrap |
| `ALLOWED_ORIGINS` | Comma-separated allowed browser origins (e.g. `https://aplus-omega.vercel.app`) — never `*` |
| `BACKUP_ENCRYPTION_KEY` | Random 32+ character passphrase for AES-256-GCM encrypted backups |

**Secret rotation checklist:**
- Previously exposed default/static passwords in the removed `SYSTEM_CREDENTIALS_DIRECTORY.pdf` and guide have been deleted/redacted. Rotate **every** campus/admin account password that ever used those defaults.
- Rotate any API key that was ever pasted into code or chat.
- Enable **TOTP Multi-Factor Authentication (2FA)** in Firebase Console (**Authentication → Settings → Multi-factor authentication** → enable **TOTP**) and enroll all Super Admin and Client Admin accounts.

**Dependency audit notes (Step 8):**
A read-only `bun audit` reported transitive advisories (`3 critical, 16 high, 13 moderate, 4 low`), primarily in:
- `vite` (dev-server advisory — keep dev server off the public internet; upgrade to `>=8.3.7` when compatible)
- `websocket-driver` (transitive inside `firebase` / `firebase-admin` Realtime Database compat — upgrade `firebase` / `firebase-admin` releases as patches ship)
- `es-toolkit` (`recharts`), `re2js` (`firebase`), `source-map-js` (`postcss`/`vite`), `ws` (`@google/genai`)

Run `bun audit fix` in a staging branch, re-run `npm test && npm run build && npm run lint`, and deploy once verified.

---

## 3. Automated Encrypted Backups & Restore Drill (Step 9)

### Daily Encrypted Firestore Backup (recommended)
1. Enable **Firebase scheduled exports / Point-in-Time Recovery (PITR)** in Google Cloud Console for database `ai-studio-b937d821-f2ae-4264-a644-bde55ae65179` (Firestore → Backups).
2. For portable offline encrypted backups, export an organization snapshot via `POST /api/tenants/backups/encrypt` (Platform Super Admin / Client Super Admin only — audited automatically) **or** encrypt a JSON export locally:
   ```bash
   BACKUP_ENCRYPTION_KEY="your-32-char-passphrase" \
     node scripts/backup-firestore-encrypted.mjs \
     --input export.json --out accord-backup-2026-12-27.enc.json
   ```
3. Store the encrypted `.enc.json` file in a separate private cloud bucket (e.g., restricted Cloud Storage or S3 with versioning) and keep `BACKUP_ENCRYPTION_KEY` in a password manager — **never** next to the backup file.

### Verify & Restore Procedure
1. **Verify integrity** (recommended monthly):
   ```bash
   BACKUP_ENCRYPTION_KEY="your-32-char-passphrase" \
     node scripts/backup-firestore-encrypted.mjs --verify accord-backup-2026-12-27.enc.json
   ```
2. **Decrypt to restore** into a staging database first:
   ```bash
   BACKUP_ENCRYPTION_KEY="your-32-char-passphrase" \
     node scripts/backup-firestore-encrypted.mjs \
     --restore accord-backup-2026-12-27.enc.json --out restored.json
   ```
3. Validate voucher counts, Trial Balance (debits === credits), and petty cash balances before switching production traffic.
4. Delete plaintext `restored.json` securely after verification.
