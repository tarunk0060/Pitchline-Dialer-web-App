# Deployment

## Option A — single host (Node + MySQL), recommended

1. **Install** Node.js 20.19+ and MySQL 8.0. The backend runtime itself supports Node.js 18.18+, but the current build and test toolchain requires 20.19+.
2. **Database**
   ```sql
   CREATE DATABASE business_dialer CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'dialer'@'%' IDENTIFIED BY '<strong password>';
   GRANT ALL PRIVILEGES ON business_dialer.* TO 'dialer'@'%';
   ```
3. **Configure** `server/.env` from `server/.env.example` (see SECURITY.md checklist). For production:
   `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`, `ALLOW_DEMO_SEED=false`, `CLIENT_URL`/`CORS_ORIGINS` = your HTTPS origin, `TELEPHONY_MODE=live` and the Vonage variables (VONAGE_SETUP.md).
4. **Install & build**
   ```bash
   npm run install:all
   npm run build                 # client → client/dist
   npm run db:migrate
   npm run db:seed               # roles, permissions, stages, dispositions, settings (no demo data)
   npm run create-admin -- --email you@company.com --name "Your Name" --employee-id EMP001
   ```
5. **Run** `NODE_ENV=production npm start`. In production the API also serves `client/dist`, so the whole app is on one origin (port 4000). Keep it running with a process manager, for example systemd:
   ```ini
   [Service]
   WorkingDirectory=/opt/business-dialer/server
   ExecStart=/usr/bin/node src/server.js
   Environment=NODE_ENV=production
   Restart=always
   User=dialer
   ```
6. **Reverse proxy with TLS** (nginx example):
   ```nginx
   server {
     listen 443 ssl http2;
     server_name dialer.example.com;
     # ssl_certificate ... ; ssl_certificate_key ... ;
     client_max_body_size 12m;
     location /socket.io/ { proxy_pass http://127.0.0.1:4000; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; proxy_set_header Host $host; }
     location / { proxy_pass http://127.0.0.1:4000; proxy_set_header Host $host; proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto https; }
   }
   ```
   Vonage webhooks then go to `https://dialer.example.com/api/webhooks/vonage/vis/<WEBHOOK_PATH_SECRET>`.

## Option B — Docker Compose

```bash
cp server/.env.example server/.env        # set secrets; for a demo keep TELEPHONY_MODE=mock
docker compose up --build                  # http://localhost:8080
```
Services: `mysql` (8.0, data volume), `server` (runs migrations + core seed, demo seed only when `ALLOW_DEMO_SEED=true`), `client` (nginx serving the build and proxying `/api`, `/socket.io`, `/uploads`). For production set `ALLOW_DEMO_SEED=false`, put TLS in front of port 8080, and change the MySQL passwords.

## Upgrades

`git pull && npm run install:all && npm run build && npm run db:migrate` then restart. New schema changes must be added as new migration files (the v1 baseline is never edited).

## Backups

Back up MySQL daily (`mysqldump --single-transaction business_dialer`) and the `server/uploads` directory (customer documents and logo). Recording audio is held by Vonage.

## Scaling notes

* Run exactly **one** instance with `JOBS_ENABLED=true` (reminders, polling, sync). Extra API instances need `JOBS_ENABLED=false`, sticky sessions for Socket.IO and a shared adapter such as `@socket.io/redis-adapter`.
* The rate limiter is in-memory per instance; use a shared store if you scale horizontally.

## Email (password reset) — not bundled

No email provider is included (to avoid required third-party subscriptions). In development the reset link is printed in the server log and returned to the forgot-password page. In production, administrators reset passwords from **Employees** (a one-time temporary password is shown and the employee must change it). To enable email later, send `authService.forgotPassword()`'s `url` through your SMTP/email service in `controllers/auth.js`.

## Switching from mock to live

1. Complete VONAGE_SETUP.md and pass the connection test.
2. Use a database **without demo data** (fresh database + `db:seed` + `create-admin`). Live mode refuses to dial demo leads anyway.
3. Set `TELEPHONY_MODE=live`, restart, map extensions, test calls with numbers you own.
4. Only then enable campaign auto-dial (**Settings → Calling → Auto-dial verified**) if your legal review allows it.
