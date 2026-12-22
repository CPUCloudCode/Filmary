# Hardcover account connection

Under **Settings → Connections**, reading status and progress, ratings, reviews, lists, reading
goals and follows can be enabled individually. Each data type can follow the common direction or use
its own direction for import, export or both sides. The global mode **Off** pauses the sync. The
schedule can be manual or automatic.

Taleshelf compares book status and progress, unambiguously matched ISBN-13 editions, ratings and
reading goals with the last state of both sides. One-sided changes follow the allowed direction. For
competing changes, the values can be kept or one side can take precedence. Taleshelf skips ambiguous
book and list matches. An edition needs an unambiguous ISBN match on the same Hardcover book to be
exported. Existing Taleshelf ratings keep their precision if Hardcover shows the same rounded value.

Reviews from Hardcover become private drafts. In the book editor a review can follow the connection
rule, stay local or be sent to Hardcover explicitly with the next sync. The export needs a Hardcover
library match and a publicly visible, published review. If there are two versions of the text, the
editor shows both to choose from. Taleshelf only replaces the displayed Hardcover text while its
version still matches. Your own changes to imported drafts are kept.

**Sync removals** allows clearing synced ratings, removing synced list memberships and follows, and
deleting Hardcover reviews that were demonstrably exported, as long as the external version is
unchanged. Review drafts you deleted on purpose stay deleted after the next sync. Complete bookshelf
entries, lists and reading goals are not deleted on both sides by the sync. Ongoing reads and the
most recently reported progress depend on the Hardcover API's model for reading sessions.

A sync works with the account of the connected person. Very large libraries, incomplete lists and
denied API access are skipped or reported as partially processed, so that missing data never counts
as a deletion. Hardcover offers no common atomic version check across both services for these
mutations. Taleshelf reads again before an export and checks the local revision before writing.
