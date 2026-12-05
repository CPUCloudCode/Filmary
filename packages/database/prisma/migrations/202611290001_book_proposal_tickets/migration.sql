-- Book proposals in review become support tickets (category BOOK_PROPOSAL) linking to the
-- review page. New proposals get theirs from the API; this adds tickets for open ones.
INSERT INTO "SupportTicket" (
  "id", "kind", "category", "title", "body", "status", "requesterId",
  "targetKind", "targetId", "sourceKey", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  'SUPPORT',
  'BOOK_PROPOSAL',
  left(
    'Buchvorschlag: '
      || coalesce(w."title", c."payload"->'fields'->>'title', a."name", 'Buch')
      || ' · '
      || CASE c."kind"
           WHEN 'CREATE' THEN 'Neues Buch'
           WHEN 'EDIT_EDITION' THEN 'Ausgabe ändern'
           WHEN 'ADD_EDITION' THEN 'Neue Ausgabe'
           WHEN 'EDIT_AUTHOR' THEN 'Autorenseite'
           WHEN 'RESTORE' THEN 'Wiederherstellung'
           ELSE 'Änderung'
         END,
    160
  ),
  left(coalesce(nullif(btrim(c."payload"->>'reason'), ''), 'Ohne Begründung eingereicht.'), 10000),
  CASE c."status" WHEN 'CHANGES_REQUESTED' THEN 'WAITING' ELSE 'OPEN' END,
  c."authorId",
  'BOOK_PROPOSAL',
  c."id",
  'book-proposal:' || c."id",
  coalesce(c."submittedAt", c."createdAt"),
  now()
FROM "BookContribution" c
LEFT JOIN "BookWork" w ON w."id" = c."workId"
LEFT JOIN "BookAuthor" a ON a."id" = c."bookAuthorId"
WHERE c."status" IN ('PENDING', 'CHANGES_REQUESTED')
ON CONFLICT ("sourceKey") DO NOTHING;
