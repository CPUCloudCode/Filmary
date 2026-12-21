# GitHub-Repository pflegen

`main` ist der Standard- und Integrationsbranch. Änderungen laufen per Pull Request aus kurzen Arbeitsbranches nach `main` und werden per Squash-Merge übernommen. Die Historie von `main` bleibt linear. Releases sind Tags auf Commits von `main`.

## Branch-Regeln

Unter **Settings → Rules → Rulesets** die Vorlage [Protect main](../.github/rulesets/main.json) für den Standardbranch importieren. Die Regeln verbieten Löschen und Force-Pushes, verlangen eine lineare Historie sowie PRs mit bestandenen Checks und erledigten Review-Diskussionen. Als Merge-Methode ist nur Squash erlaubt; in den Repository-Einstellungen sind Merge-Commits und Rebase-Merges deaktiviert und Arbeitsbranches werden nach dem Merge gelöscht. Die Bypass-Liste bleibt leer. Für die Pflege durch eine einzelne Person genügt ein PR mit CI. Sobald ein unabhängiger Maintainer regelmäßig reviews durchführen kann, eine Pflichtfreigabe einrichten.

Der Pflichtcheck `foundation` aus [Taleshelf checks](../.github/workflows/ci.yml) prüft jeden PR nach `main` und jeden Push auf `main`. Als Check-Quelle ist **GitHub Actions** hinterlegt.

## Öffentlich betreiben

- GitHub Actions mit standardmäßig lesendem Token betreiben. Die Freigabe von Actions-Läufen für alle externen Beitragenden aktivieren. Vor Freigabe insbesondere Änderungen an Workflows und ausgeführten Build-Skripten prüfen. Externe PRs laufen auf GitHubs gehosteten Runnern mit Testdaten. Deploy-Zugangsdaten gehören in getrennte, geschützte Umgebungen oder in den Release-Prozess außerhalb der PR-CI.
- Private Sicherheitsmeldungen, Dependabot Alerts, Secret Scanning und Push Protection aktivieren. Code Scanning für JavaScript und TypeScript einrichten und Befunde prüfen. Dependabot-Updates und Sicherheitsupdates kommen als PRs nach `main` und durchlaufen dieselben Checks.
- Releases mit einem Tag zum passenden Commit auf `main` verknüpfen und bei der Weitergabe den vollständigen Lizenztext und die Drittanbieterhinweise beilegen. [Elastic License 2.0](../LICENSE) · [Drittanbieterhinweise](../THIRD_PARTY_NOTICES.md)

Vor einer erstmaligen Veröffentlichung Git-Historie, Branches, Tags, Issues, PRs, Actions-Logs und Artefakte privat prüfen. Eine Änderung der Repository-Sichtbarkeit macht auch frühere Actions-Logs sichtbar. Bei einem tatsächlich eingecheckten Zugang zuerst die Zugangsdaten ersetzen und anschließend die betroffene Historie bereinigen oder einen geprüften Stand in einem neuen öffentlichen Repository bereitstellen. [GitHub zur Sichtbarkeit](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility) · [Sensible Daten aus GitHub entfernen](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
