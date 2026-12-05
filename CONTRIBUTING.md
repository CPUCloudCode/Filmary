# Zu Filmary beitragen

Fehler und Vorschläge kannst du in den [GitHub Issues](https://github.com/CPUCloudCode/Filmary/issues) melden. Sicherheitslücken bitte [vertraulich melden](SECURITY.md). Verwende in Beispielen synthetische Daten und anonymisiere Screenshots und Logs.

1. Forke das Repository und erstelle von `main` einen kurzen Arbeitsbranch, etwa `feature/watchlist-filter` oder `fix/calendar-timezone`.
2. Folge der [lokalen Einrichtung](README.md#lokal-starten) und den [Projektkonventionen](AGENTS.md). Halte Änderungen auf die Aufgabe begrenzt und dokumentiere Änderungen an Verhalten, Konfiguration oder Datenmodell.
3. Führe `pnpm format:check` und `pnpm check` aus. Bei Änderungen an Browserabläufen teste den betroffenen Pfad mit `pnpm test:e2e` im lokalen Docker-Stack.
4. Öffne einen Pull Request gegen `main`. Beschreibe die Änderung, die ausgeführten Prüfungen und mögliche Auswirkungen beim Upgrade. Nach bestandener CI führt ein Maintainer den PR per Squash-Merge zusammen.

Mit deinem Pull Request stellst du deinen eigenen Beitrag unter die [Elastic License 2.0](LICENSE). Reiche Code und Assets ein, die du unter den jeweiligen Bedingungen veröffentlichen darfst. Kennzeichne Fremdmaterial und füge erforderliche Lizenzhinweise bei. [Drittanbieterhinweise](THIRD_PARTY_NOTICES.md)
