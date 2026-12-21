# TaleShelf · Arbeitskonventionen

- Produktvision: docs/PRODUCT.md. Architektur: docs/ARCHITECTURE.md. Aktueller Funktionsumfang/Ausbau: docs/ROADMAP.md. Designauftrag: docs/DESIGN_BRIEF.md. Releases, VPS-Betrieb, Kapazität, TMDB-Budget und Mail: docs/DEPLOYMENT.md (nie auf dem Server bauen). Native Apps (Capacitor/Tauri, Login-Übergabe, Releases `apps-v*`): docs/APPS.md.
- pnpm-Monorepo mit Turborepo. Next.js-Web, NestJS-API, BullMQ-Worker und Keycloak sind getrennte Prozesse.
- Keine .env-Dateien, Tokens, privaten Schlüssel, lokalen Artefakte, Datenbank-Dumps oder generierten Build-/Prisma-Dateien committen. Nur die bereinigten .env.example und .env.production.example gehören in Git.
- Fachliche Browserzugriffe über /api und die gemeinsamen Verträge; keine DB-/IdP-Admin-Zugriffe im Frontend. OIDC, HttpOnly-Sitzungen, CSRF, Rollen und private Defaults erhalten.
- Die App läuft lokal unter http://localhost:4180. Bestehende Daten und Sitzungen berücksichtigen; nur betroffene Dienste neu bauen. Keine Datenbank-/Volume-Resets als Routine.
- Neue Umgebung: pnpm env:init; docker compose up -d --build --wait; node --env-file=.env scripts/configure-identity.mjs. Web-Änderung: docker compose up -d --build web. Änderungen an API/Worker entsprechend gezielt bauen.
- Validierung passend zur Änderung: pnpm format:check, pnpm check und kritische Browser-Flows (pnpm test:e2e mit lokalem Docker-Stack). README.md beschreibt die Docker-Toolchain, wenn keine vollständige lokale Paketinstallation verfügbar ist.
- Metadaten sind echte TMDB-Daten; fehlende Konfiguration offen anzeigen. Geplante Episoden-/Social-/Analytics-Funktionen nicht als umgesetzt darstellen.
- Keine absoluten Pfade aus fremden Entwicklerumgebungen für die Implementierung voraussetzen.
