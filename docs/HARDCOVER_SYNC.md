# Hardcover-Kontoverbindung

Unter **Einstellungen → Verbindungen** lassen sich Lesestatus und Fortschritt, Wertungen,
Rezensionen, Listen, Leseziele und Follows einzeln aktivieren. Jede Datenart kann der gemeinsamen
Richtung folgen oder eine eigene Richtung für Import, Export oder beide Seiten verwenden. Der
globale Modus **Aus** pausiert den Abgleich. Der Zeitplan kann manuell oder automatisch sein.

TaleShelf vergleicht Buchstatus und Fortschritt, eindeutig zugeordnete ISBN-13-Ausgaben,
Wertungen und Leseziele mit dem letzten Stand beider Seiten. Einseitige Änderungen folgen der
erlaubten Richtung. Bei konkurrierenden Änderungen lassen sich die Werte erhalten oder einer
Seite Vorrang geben. TaleShelf überspringt uneindeutige Buch- und Listenzuordnungen. Eine
Ausgabe braucht für den Export eine eindeutige ISBN-Zuordnung beim selben Hardcover-Buch.
Bestehende TaleShelf-Wertungen behalten ihre Genauigkeit, wenn Hardcover denselben gerundeten Wert
anzeigt.

Rezensionen aus Hardcover werden private Entwürfe. Im Bucheditor kann eine Rezension der
Verbindungsregel folgen, lokal bleiben oder beim nächsten Abgleich ausdrücklich an Hardcover
gehen. Der Export braucht eine Hardcover-Bibliothekszuordnung und eine öffentlich sichtbare,
veröffentlichte Rezension. Gibt es zwei Textversionen, zeigt der Editor beide zur Auswahl.
TaleShelf ersetzt den angezeigten Hardcover-Text nur, solange dessen Version übereinstimmt.
Eigene Änderungen an importierten Entwürfen bleiben erhalten.

**Entfernungen abgleichen** erlaubt das Leeren synchronisierter Wertungen, das Entfernen
synchronisierter Listenmitgliedschaften und Follows sowie das Löschen nachweislich exportierter
Hardcover-Rezensionen, solange die externe Version unverändert ist. Absichtlich gelöschte
Rezensionsentwürfe bleiben nach dem nächsten Abgleich gelöscht. Vollständige Bücherregal-Einträge,
Listen und Leseziele werden durch den Abgleich nicht beidseitig gelöscht. Laufende Lesungen und
die zuletzt gemeldeten Fortschrittsdaten hängen vom Hardcover-API-Modell für Lesedurchgänge ab.

Ein Abgleich arbeitet mit dem Konto der verbundenen Person. Großbibliotheken, unvollständige
Listen und verweigerte API-Zugriffe werden übersprungen oder als teilweise verarbeitet gemeldet,
damit fehlende Daten nicht als Löschung gelten. Hardcover bietet für diese Mutationen keine
gemeinsame atomare Versionsprüfung über beide Dienste. TaleShelf liest vor einem Export erneut
und prüft vor dem Schreiben die lokale Revision.
