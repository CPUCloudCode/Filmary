# Bücher

Verträge, Endpunkte, Cache-Regeln und Ausbaugrenzen: [docs/BOOKS.md](../../../../docs/BOOKS.md).

Der Kontext ist unabhängig von den Film-/Serien-Verträgen. `catalog` verwaltet importierte
Werke und Ausgaben, `provider-cache` koordiniert dauerhaften Cache und externe Last,
`library` verwaltet ausschließlich persönliche Lesedaten, `contributions` prüfbare lokale
Ergänzungen und `reviews` eigene Rezensionen. Controller verwenden die bestehende OIDC-/CSRF-
Sitzung und bestehende Rollen und Publikationssperren.
