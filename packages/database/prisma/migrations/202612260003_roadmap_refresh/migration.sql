-- Refresh the original public plans from 202611120003_support_staff. Their IDs were
-- generated separately in each database. Match the original editorial text instead,
-- so this also works on an empty installation without importing development data.
BEGIN;

UPDATE "RoadmapItem" AS item
SET title = plan.new_title,
    body = plan.new_body,
    status = 'LIVE',
    position = plan.position,
    "updatedAt" = now()
FROM (VALUES
  ('Watch-Kalender', 'Kommende Folgen deiner Serien als Tagesübersicht mit gebündelter Erinnerung.',
   'Watch-Kalender', 'Kommende Folgen, Filmstarts, persönliche Pläne und Watch-Abende im Kalender – mit gebündelten Erinnerungen und iCal-Abo.', 10),
  ('Erklärbare Empfehlungen', 'Vorschläge mit nachvollziehbaren Gründen, ohne KI-Pflicht.',
   'Erklärbare Empfehlungen', '„Für dich“ schlägt Filme und Serien anhand deines Geschmacks vor und erklärt die Gründe. Empfehlungen von Freund:innen findest du im selben Bereich.', 20),
  ('Jahresrückblick', 'Dein Jahr in Filmen und Serien.',
   'Jahresrückblick', 'Dein Jahr in Filmen, Serien und Büchern als Statistik und animierte Story mit freiwilliger Freigabe. Der Rückblick öffnet jedes Jahr im Dezember.', 30),
  ('Gemeinsam schauen', 'Geteilte Watchlists und Watch-Abende mit Abstimmung.',
   'Gemeinsam schauen', 'Geteilte Listen, Watch Circles mit gemeinsamen Titelvorschlägen und Watch-Abende mit Terminumfragen und Einladungen – auch für Gäste ohne Konto.', 40),
  ('Spoiler-Schutz nach Fortschritt', 'Inhalte nach deiner zuletzt gesehenen Folge ausblenden.',
   'Spoiler-Schutz nach Fortschritt', 'Spoiler in Serienrezensionen, Community-Beiträgen und Kommentaren anhand deines eigenen Episodenfortschritts schützen und bei Bedarf aufdecken.', 50),
  ('Trakt-Import', 'Verlauf und Listen von Trakt übernehmen.',
   'Trakt-Import und Abgleich', 'Übernimm deine Bibliothek, Sichtungen und Episoden von Trakt per Datei oder Kontoverbindung. Listen und Episodenbewertungen lassen sich ebenfalls abgleichen.', 60),
  ('Besser organisieren', 'Prioritäten, Wiedervorlagen, Tags und Mehrfachbearbeitung.',
   'Besser organisieren', 'Prioritäten, Wiedervorlagen, eigene Tags, erweiterte Bibliotheksfilter und Mehrfachbearbeitung helfen dir beim Planen.', 70),
  ('Offline-App', 'Taleshelf als installierbare App, auch unterwegs.',
   'Installierbare Web-App', 'Taleshelf lässt sich als Web-App auf unterstützten Geräten installieren. Ohne Verbindung steht eine Offline-Seite zur Verfügung.', 80),
  ('Offline-App', 'Reelio als installierbare App, auch unterwegs.',
   'Installierbare Web-App', 'Taleshelf lässt sich als Web-App auf unterstützten Geräten installieren. Ohne Verbindung steht eine Offline-Seite zur Verfügung.', 80),
  ('Weitere Medien', 'Zum Beispiel Bücher – getrennt von Filmen und Serien.',
   'Bücher und Lesebibliothek', 'Bücher, Autor:innen und Reihen entdecken, Lesefortschritt und Leseziele verfolgen, Rezensionen schreiben und den Buchkatalog gemeinsam pflegen.', 90)
) AS plan(old_title, old_body, new_title, new_body, position)
WHERE item.title = plan.old_title
  AND item.body = plan.old_body
  AND item."createdById" IS NULL
  AND item."ideaId" IS NULL
  AND item.published
  AND item.status <> 'DECLINED';

-- Add public follow-up plans documented in ROADMAP.md and APPS.md. Existing
-- editorial entries (including drafts with the same title) take precedence.
INSERT INTO "RoadmapItem" (id, title, body, status, position, published, "updatedAt")
SELECT gen_random_uuid(), plan.title, plan.body, plan.status, plan.position, true, now()
FROM (VALUES
  ('Native Apps veröffentlichen', 'Die Android- und Desktop-Grundlagen sind vorbereitet. Geplant sind die Veröffentlichung im Google Play Store und Microsoft Store sowie später iOS und macOS.', 'ACCEPTED', 10),
  ('Push-Benachrichtigungen in den Apps', 'Kalendererinnerungen und ausgewählte Taleshelf-Benachrichtigungen über einen eigenen Push-Kanal auf dem Gerät erhalten.', 'ACCEPTED', 20),
  ('Bibliothek offline lesen', 'Prüfen, wie sich die eigene Bibliothek in den nativen Apps mit geschütztem lokalem Speicher auch ohne Internetverbindung anzeigen lässt.', 'REVIEW', 10),
  ('Episodenrückblicke erweitern', 'Für den Wiedereinstieg in Serien weiterführende, spoilerarme Zusammenfassungen bis zum eigenen Fortschritt prüfen.', 'REVIEW', 20)
) AS plan(title, body, status, position)
WHERE NOT EXISTS (SELECT 1 FROM "RoadmapItem" AS existing WHERE existing.title = plan.title);

COMMIT;
