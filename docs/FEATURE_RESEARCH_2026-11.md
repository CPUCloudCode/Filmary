# Taleshelf · Feature research and expansion proposal

As of **November 11, 2026**. A basis for deciding on further development; the expansions proposed here were not implemented at that time. Status notes were added later.

## 1. Recommendation

Taleshelf should focus on three questions:

1. **What do I watch today?** A few suitable suggestions from your own library, with a time budget and comprehensible reasons.
2. **How do I get back in?** Continue shows after a break without losing the thread or being spoiled.
3. **What do we watch together?** Make a joint decision and still keep personal progress, ratings and permissions.

This fits the product vision and already works for individuals or small groups of friends. Additional rankings and a larger public feed, by contrast, first need an active community.

**My first choice:** "Watch tonight", smart library views and a private notepad for shows. After that, consistent spoiler protection. As the next branch, either differentiated ratings for personal use or Watch Circles for social use.

## 2. Basis and limits of the research

- Taleshelf: [product vision](PRODUCT.md), [architecture](ARCHITECTURE.md), [roadmap](ROADMAP.md), [data transfers](DATA_TRANSFERS.md), README and spot checks in the current Prisma schema and the API modules for lists, reviews and community.
- Market: official product pages, help pages, changelogs and API documentation of Letterboxd, AniList, TMDB, Trakt, Serializd, TV Time, Fable and specialized selection apps.
- No complete test of all signed-in interfaces, subscriptions, regional variants or experiments. In part, only the publicly indexed official documentation was accessible. API fields prove capabilities of the data model, not automatically a good flow in the interface.
- **"Nobody else has it" cannot be seriously proven this way.** Independent ideas below are product hypotheses. A missing public description does not prove a missing feature.
- The older design brief still describes some features as planned that have been implemented since. For the current state, the newer roadmap and the existing code take precedence. The inventory comparison is not a complete functional acceptance.

Labels for the opportunities:

| Label           | Meaning                                                                               |
| --------------- | ------------------------------------------------------------------------------------- |
| **Adoption**    | Demonstrably exists elsewhere; useful for Taleshelf, but not an argument for novelty. |
| **Combination** | Known building blocks result in a flow that fits Taleshelf particularly well.         |
| **Experiment**  | An independent proposal with unproven demand; test it on a small scale first.         |

## 3. What the market already covers

| Platform                       | Publicly documented features                                                                                                                                                                                                                                                                                                                                             | Conclusion for Taleshelf                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **TMDB**                       | Account lists and account-based show recommendations are documented. [Lists](https://developer.themoviedb.org/reference/account-lists), [recommendations](https://developer.themoviedb.org/v4/reference/account-tv-recommendations)                                                                                                                                      | Another watchlist or "similar titles" are not enough to stand out.                                                           |
| **Letterboxd**                 | Diary, reviews, lists, yearly/overall statistics; additionally list statistics, provider filters, availability notices, friends' average and individual images depending on the subscription. Themes and nanogenres exist too. [Product scope](https://embed.letterboxd.com/about/pro/), [help on discovery](https://letterboxd.com/faq/)                                | Do not sell a year in review, finer genre discovery or different posters as a new invention.                                 |
| **AniList**                    | Freely named rating dimensions, custom list sections, planning priority and rewatch counters are part of the API model. Incomplete dates are supported. [List options](https://docs.anilist.co/reference/input/medialistoptionsinput), [entries](https://docs.anilist.co/reference/object/medialist), [FuzzyDate](https://docs.anilist.co/reference/object/fuzzydate)    | Particularly good models for a powerful personal library and honest historical data.                                         |
| **AniList**                    | Tags can carry spoiler flags; an episode airing schedule is documented. [Tags](https://docs.anilist.co/reference/object/mediatag), [airing schedule](https://docs.anilist.co/reference/object/airingschedule)                                                                                                                                                            | Tags and calendars are proven tools. Taleshelf's opportunity lies in the interplay with movie/show progress and permissions. |
| **Trakt**                      | The update of October 15, 2026 describes editable smart lists from library/watchlist/recommendations, lists with collaborators and seasons/episodes, as well as calendar subscriptions and Plex synchronization. Shared recommendations remember the recommending person. [Official update](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026) | Smart lists, shared lists, mixed playback orders and recommendation history are already taken.                               |
| **Serializd**                  | Show tracking, community, lists for shows and episodes and imports from TV Time and Trakt. [Official FAQ](https://serializd.com/)                                                                                                                                                                                                                                        | "Letterboxd for shows" alone is not an open gap in the market.                                                               |
| **TV Time / Fable**            | TV Time advertises spoiler-free fan discussions; Fable has TV clubs with episode-bound discussion rooms and milestones. [TV Time](https://play.google.com/store/apps/details?hl=en&id=com.tozelabs.tvshowtime), [Fable](https://fable.co/blog/our-story-world-just-got-bigger-welcome-home-bookworms-and-binge-watchers)                                                 | An episode room with a spoiler warning is not a unique selling point.                                                        |
| **Specialized selection apps** | Synema and FlickMate offer group decisions by swiping; FlickMate also votes and duels. [Synema](https://www.synemaapp.com/), [FlickMate](https://www.flickmate.app/)                                                                                                                                                                                                     | "Tinder for movie nights" exists too. Value comes from the integration with your own library.                                |

The roadmap should therefore distinguish between **useful completeness** and **deliberate differentiation**. No unconfirmed assumption is made here about Letterboxd's future or current scope for shows; the recommendation does not depend on it.

## 4. What Taleshelf already has

According to the current roadmap and spot checks, these foundations already exist:

- Movie/show library, custom lists, various rating scales and private title notes.
- Episode progress and episode ratings, watch events, rewatches, diary and extensive statistics.
- Profiles, friendships, follows, blocking and separate section permissions.
- Reviews with comments/likes, communities with polls and moderation, notifications.
- TMDB discovery, pages for people/studios/networks, streaming information and five languages.
- Letterboxd/spreadsheet import with matching and undo, and an account export.

These things are not proposed again as new features here. New ideas build on them.

The existing roadmap already has **planned**, among other things, a calendar, release notifications, recommendations, shared lists/evenings, progress-dependent spoiler protection, yearly reviews, compatibility, an offline PWA, filter templates and bulk actions. The following proposals make these points concrete and add new possibilities.

## 5. Prioritized selection

Effort: a rough estimate in **person days (PD)** for one person familiar with the project, including UI/API, necessary migrations and suitable checks. Not a commitment; external data quality and existing technical debt can increase the effort. Related work shares foundations, so the ranges are not an exactly additive project calculation.

"Benefit" and "profile" are my assessment, not measured market data. Profile means how recognizable the product is, not worldwide novelty.

| ID  | Feature                                  | Kind                   | Benefit / profile  | First increment | Order                         |
| --- | ---------------------------------------- | ---------------------- | ------------------ | --------------- | ----------------------------- |
| F01 | Watch tonight                            | Combination            | very high / medium | 5–8 PD          | first                         |
| F06 | Smart views + tidying up the watchlist   | Adoption + combination | very high / medium | 5–8 PD          | first                         |
| F03 | Show notes and getting back in           | Combination            | high / high        | 5–8 PD          | first                         |
| F02 | Progress-dependent spoiler protection    | Combination            | very high / high   | 10–15 PD        | then, foundation for social   |
| F05 | Custom rating dimensions                 | Adoption               | high / medium      | 4–7 PD          | then, personal focus          |
| F04 | Watch Circles and choosing together      | Combination            | high / medium      | 10–15 PD        | then, social focus            |
| F07 | Rating history for rewatches             | Combination            | high / high        | 8–12 PD         | second round                  |
| F09 | Personal calendar and season readiness   | Adoption + combination | high / medium      | 6–10 PD         | second round                  |
| F08 | Explainable recommendations with control | Combination            | high / medium      | 10–15 PD        | after the library tools       |
| F10 | Personal recommendation cards            | Combination            | medium / medium    | 4–7 PD          | when small groups need it     |
| F12 | Compare tastes                           | Adoption + combination | medium / medium    | 6–10 PD         | with active groups of friends |
| F11 | Curated viewing routes                   | Combination            | medium / high      | 15–25 PD        | later, a small pilot          |

### F01 · Watch tonight

**Problem:** A large watchlist helps little if you have 70 minutes and finally want to choose something.

**Flow:** "I have 70 minutes" → movies or next episodes → optionally provider/region → at most three suggestions with reasons: "Fits your time window", "On your list for a while", "Next unwatched episode". A suggestion leads directly to the existing title detail or tracking.

**First version:** Your own planned/running titles, available runtimes, a certain next episode, deterministic sorting and "skip today". Useful even without friends and many ratings. With an empty library, offer the existing discovery.

**Limits:** Do not count an unknown runtime as fitting. The availability of a show does not automatically confirm every episode. Take mood only from voluntary tags of your own at first; do not derive "cozy" or "no cliffhanger" from arbitrary TMDB keywords as an established fact.

**Acceptance:** The time budget holds for known runtimes; jumps in episode progress are considered; a rejection changes no library status. To measure: do test users find a choice faster than with their normal list?

### F02 · Spoiler protection by actual progress

**As of November 14, 2026:** first version implemented (reviews, community posts including comments and notifications, personal episode protection). Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Problem:** A warning in a post does not protect against spoilers in headlines, preview images, e-mails or search results.

**Flow:** "I am at S02E04" → unknown episode titles and images stay covered; posts state which episodes they assume. With several linked titles, all requirements must be met.

**First version:** Episode metadata and posts with an explicit episode reference; the same server-side rule for feed, detail, search, notification and e-mail. Spoilers with an unclear assignment stay covered. Conservative guest view, deliberate revealing possible.

**Special value:** Uniform protection across the entire app. That others offer episode-bound discussions is documented above; the scope proposed here is Taleshelf's approach to differentiation, not a proven claim of worldwide novelty.

**Limits:** No automatic guarantee for wrongly marked user texts. Cast, trailers and general show descriptions can be spoilers too; a later strict mode can hide them across the board. Complete semantic detection is not part of the first version.

**Acceptance:** Gaps in episodes count as unwatched; a comment takes over at least the requirements of its parent post. Covered content is also missing from API responses, page metadata and mail previews instead of only being blurred.

### F03 · "Where was I?", a personal notepad for shows

**As of November 14, 2026:** first version implemented (private notes with the episode position, a card for getting back in, "Get back in" on the home page). Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Problem:** After a break, you know the progress but no longer the open questions or the reason why you wanted to keep watching.

**Flow:** When pausing, voluntarily save three short notes: "This is what happened", "This is what I am curious about", "This is why I keep watching". On the return visit, they appear with the last watch date and the next unwatched episode.

**First version:** Private notes with an episode reference, text templates and an area for getting back in. Previous general title notes are kept. The feature is useful even without automatically generated summaries.

**Later:** Curated summaries per episode with origin and spoiler limit. A complete overview of a show is not a safe basis for the state in between. An AI recap would have to receive only permitted episode sources and would be a separate experiment.

**Acceptance:** Notes stay private and can be exported; the return view contains no plot of later episodes. Check with some people who actually pause shows: does the notepad help, or is it never filled in?

### F04 · Watch Circles

**Problem:** A shared watchlist neither decides the movie night nor explains who you follow which show with.

**As of December 13, 2026:** first version implemented (invitations among friends, roles, suggestions, independent voting, selection with reasons, time budget and shared services, watch night from the circle). Circle progress for shows and guest access are open. Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Flow:** Create a private circle → explicitly suggest titles → choose a time budget and shared providers → vote independently "yes / maybe / not today" → a small joint selection.

**First version:** Invitations for Taleshelf accounts, roles for administration/members, manual candidates, voting, one planned session. Result with explainable reasons, such as "everyone agreed". Each person confirms watch events themselves.

**Differentiation:** The same circle can later accompany a show. Your own progress and the circle's progress stay distinguishable; nobody is marked as finished by another person's action. Private libraries do not automatically become group lists.

**Limits:** Swipe selection already exists. Separate progress per parallel viewing context, guest access and real-time player synchronization would be further, considerably larger stages.

**Acceptance:** Removed members lose access; private votes are only shown as agreed; every tracking write only affects your own account. Check the need with two or three real groups.

### F05 · Ratings by your own criteria

**Model:** AniList allows named advanced scoring categories. [Documentation](https://docs.anilist.co/reference/input/medialistoptionsinput)

**Flow:** Optionally rate, for example, plot, characters, atmosphere, acting and music. Different templates for movies and shows; the overall rating can still be used directly.

**First version:** A few optional dimensions, fixed internal values 1–100, a clear display of the chosen scale. Existing overall ratings stay unchanged. A calculated suggestion may only become the overall rating after confirmation.

**Later:** Weighted templates and statistics: "Atmosphere matters more than action in your favorites." Only derive such statements from dimensions that actually exist.

**Acceptance:** Partially filled criteria create no misleading zero rating; changes to templates do not silently change old ratings. The editor stays quick to use without the additional fields.

### F06 · Smart views and a relaxed watchlist

**Model:** Trakt documents rule-based smart lists. Taleshelf already has filters and custom lists, but according to the roadmap, stored rules are still planned. [Trakt update](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Flow:** Save filters as "Short movies", "Paused shows" or "On the list for long". In addition, "show again later", personal priority and optional tags of your own. A title disappears from "Watch tonight" without losing its status.

**First version:** Private saved library filters with a versioned rule model, priority and snoozing. Bulk actions with a preview and a clear selection limit. Visibly distinguish static lists and dynamic views.

**Later:** Regional availability as a rule, as soon as cache and data quality are reliable enough. Only offer supported conditions; not all discovery filters are available on local metadata.

**Acceptance:** Rules work after a reload and explain their results. Outdated rules fail comprehensibly. No reminders or lost streaks for deliberately leaving a show aside.

### F07 · "9 back then, 7 today", a personal rating history

**As of November 21, 2026:** first version implemented (history through a database trigger with a starting state, correction window of 15 minutes, "after rewatching"). Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Problem:** A current overall rating does not tell how a title came across in a later viewing.

**Flow:** Note the rating for the specific viewing; the title page shows the current rating and optionally your own development. Later, first viewing and rewatch can be compared.

**First version:** Historical rating states with time, origin and an optional reference to the viewing. A pure correction stays distinguishable from a new rewatch rating. Do not invent old values afterwards.

**Technical connection point:** Currently, the overall rating is on `UserMediaEntry.rating`; `WatchEvent` contains no corresponding rating. A supplementary history fits better than counting the one current rating several times in statistics. There is currently one review per author/title; several viewing-related reviews would have to be planned separately.

**Acceptance:** Community averages still count at most one current rating per person and title. Existing users see a comprehensible starting state from the introduction, not a reconstructed past.

### F08 · Explainable recommendations you can influence

**As of November 21, 2026:** first version implemented as "For you" (reasons from TMDB recommendations of liked titles, directors, genres; popularity and your own subscriptions named separately; not today, not interested, no longer because of a title/genre, "something different"). Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Flow:** "Why this title?" shows verifiable reasons. Feedback: "already watched", "not this topic", "not today", "more outside my usual selection".

**First version:** Weighted genres, your own ratings and existing metadata; a clear separation of personal signal, popularity and regional availability. A few suggestions with deliberately some variety. Configuration and hidden items stay private.

**Limits:** TMDB already offers account-based recommendations; Letterboxd describes discovery based on watched/liked movies. The opportunity lies in controllability and integration, not in the word "recommendation". [TMDB](https://developer.themoviedb.org/v4/reference/account-tv-recommendations), [Letterboxd](https://letterboxd.com/faq/)

**Acceptance:** Reasons come from real data; a cold start works through a small voluntary selection or an existing watchlist. Only consider a display like "97% your taste" after suitable calibration and validation.

### F09 · Calendar and "I am waiting for the whole season"

**As of November 14, 2026:** calendar (Nov 12) and iCal subscription implemented; collected notification and waiting strategy followed on November 14 and 15.

**Flow:** A calendar with upcoming episodes of your own shows; additionally a personal waiting strategy: weekly, collect a few episodes or be reminded after the announced season finale.

**First version:** Known air dates, time zone, day overview, collected notification and no repeated messages after metadata corrections. A known season can count as presumably aired; this is no guarantee of completeness at your own provider.

**Data:** TMDB documents provider information at season level too. It helps but does not replace checking a specific episode, language version or a future end of a license. The API provides no complete direct streaming links. [Season providers](https://developer.themoviedb.org/reference/tv-season-watch-providers)

**Acceptance:** Unknown dates stay unknown; moved dates update instead of duplicating. "Airs today", "season aired according to metadata" and "listed at a provider" stay separate statements. Calendar subscriptions with revocable access only as the next slice.

### F10 · Personal recommendation cards

**Flow:** Recommend a title to a friend, with a short reason of your own and a voluntary spoiler-free note. The recipient can plan it, put it off or silently decline. Optionally reply after watching.

**First version:** Only for confirmed friends and with an off switch; no read receipt or automatic publication. In your own account, the origin of the recommendation stays traceable.

**Market limit:** Trakt already remembers who shared a title. Taleshelf's extension would be a deliberately designed exchange with states and feedback. [Trakt](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Acceptance:** Blocking ends delivery; private watch events are not disclosed by replies or automatic status messages. Only build it once friends actually exchange recommendations outside the app regularly.

### F11 · Viewing routes through movie series and shows

**Flow:** A curated route can connect movies, seasons and individual episodes: release order, an alternative order or a small thematic journey with reasons.

**First version:** A few editorially maintained routes, unambiguous entries, origin and version of the order, progress from your own watch events. Distinguish required and optional steps; no blanket "filler" verdicts.

**Data and market limit:** TMDB offers episode groups as a possible building block but no guaranteed complete franchise graph. Trakt already supports mixed lists with episodes. [TMDB episode groups](https://developer.themoviedb.org/reference/tv-series-episode-groups), [Trakt](https://roadmap.trakt.tv/changelog/rocket-trakt-product-update-october-2026)

**Acceptance:** Route changes overwrite no watch events. Alternative episode order and progress/spoiler checks refer to stable episode IDs. Community editing with moderation only after a successful editorial pilot.

### F12 · Compare tastes without false precision

**As of November 14, 2026:** first version implemented (profile tab "Compare", minimum number 10, rating distance separate). Details in the [roadmap](ROADMAP.md#phase-4--special-features).

**Flow:** Titles rated by both, biggest matches and differences, separately for movies and shows. In addition: "The other person likes these publicly visible titles, and you are still missing them."

**First version:** An explicit comparison between shared profiles; the number of shared ratings is always visible. No percentage for a sample that is too small or unsuitable. Proposal for the pilot: at least ten shared ratings for a summarizing figure, to be checked later against real data.

**Acceptance:** Title/section permissions and blocks are applied again on reading. No private title appears through intersections, counts or recommendation reasons. Do not confuse differently strict rating habits with different taste.

### F13 · Your own streaming subscriptions and personal availability

**Additional user request of November 11, 2026; partially implemented since November 12** (settings with an optional end of the subscription, title detail, "Watch tonight", tiles under "In progress"). Since November 12 also with a country per account. Documented since November 21: subscription filters in search/discovery, library and saved views are implemented; state in the [roadmap](ROADMAP.md#your-own-streaming-subscriptions). Supplements F01, F06 and the general provider information that already exists.

**Flow:** In the settings, enter your own active streaming services and the region. After that, filter by "Included in my subscriptions" in search, discovery and library. "Watch tonight" only considers matching subscriptions of your own. On title details, **"You can watch this now"** appears directly with your available services.

**First version:** A private multiple selection in the account, subscriptions that can be activated/deactivated, a regional comparison with the existing provider data and a shared filter for the affected areas. Saved views refer to your current subscriptions at the time, so that a subscription change also updates their results. Streaming credentials are not needed.

**Limits:** Renting, buying and add-on channels you do not subscribe to do not count as included in your subscription. Without subscriptions, offer a way into the settings; if data is missing, show "availability unknown" instead of a positive promise. Information about a show/season does not automatically confirm every specific episode, language version or package level. On title details, highlight your matching subscriptions and keep further offers separate.

**Acceptance:** Subscriptions and region are kept after a reload; deactivated services disappear from matching results. Time budget and episode progress still apply for F01. A title without a matching subscription is not silently slipped in there as an alternative. Check region changes, saved filters, empty results and desktop/mobile display.

**Classification:** A useful extension of the existing flows, no claim to novelty. The implementation list is in the [roadmap](ROADMAP.md#your-own-streaming-subscriptions).

## 6. More independent experiments

These ideas have a higher conceptual appeal but no proven demand yet. For none of them is it claimed that it has never been implemented anywhere in the world.

| Idea                                       | Concrete flow                                                                                                                     | Small test                                                                     | Main uncertainty                                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **E01 · Theory time capsule**              | Seal a private guess after an episode and open it again after a chosen episode. Later optionally compare it in a circle.          | A private note with a reopening point and the original state; no points.       | Is the added value over a normal note understood? Later edits would have to be recognizable as a new version. |
| **E02 · Blind rating**                     | Hide community scores for unwatched titles; first give your own rating, then compare.                                             | A personal switch for detail and search cards.                                 | Users can see scores elsewhere; promise no scientific independence.                                           |
| **E03 · Double feature with a connection** | Suggest two movies for a time budget and explain the connection: same director, contrasting genres or a theme you chose yourself. | From your own watchlist with runtime plus a break; no generated plot analysis. | Are two concrete suggestions more helpful than a single choice?                                               |
| **E04 · Relationship diary**               | Voluntarily assign watch events to a context: alone, with a partner, among friends; memories and rewatch comparison.              | Private context labels of your own, no assignment of other accounts yet.       | High sensitivity, little demand? Social linking needs the consent of everyone involved.                       |
| **E05 · Journey outside the habit**        | "A movie from a country that is new to me" or "a director I do not know yet", with a comprehensible selection.                    | A voluntary discovery slot in F01/F08.                                         | The production country is no proof of cultural identity; treat metadata and selection coverage openly.        |

**E01** as a supplement to the notepad for shows and **E02** as a small attempt at a more personal rating experience seem particularly fitting. Test with a few people first before it becomes a larger social system.

## 7. Further useful additions

| Addition                                              | Why it can help                                                                                     | Classification                                                                                                        |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Custom tags, planning priority, imprecise watch dates | Organize large libraries better; "watched in 2021" should not appear as an invented day in January. | AniList as the model; date precision must be preserved through export and statistics.                                 |
| Season ratings                                        | Supplement the existing title and episode ratings.                                                  | Implemented since November 21: your own private rating per season, separate from the calculated episode average.      |
| Year in review with a comparison                      | A nice occasion to look at existing real data again.                                                | Useful, but already established at Letterboxd and others.                                                             |
| Reliable Trakt import                                 | Lowers the hurdle of switching for fans of shows.                                                   | Already planned; import first, later possibly continuous synchronization.                                             |
| PWA and offline reading at first                      | Make the library available on the go.                                                               | Offline writing with conflict resolution is considerably more complex and to be planned separately.                   |
| Viewing details                                       | Optionally note cinema, home, format or your own version.                                           | Since November 21: place and private note per watch event, diary filter and year in review; format/version as a note. |
| Content warnings                                      | Consider voluntary sensitivities.                                                                   | Only with suitable origin, license and data coverage. "No warning available" does not mean "harmless".                |

## 8. Technical implementation in the existing project

The following names are model proposals, not a request to create all tables in advance.

| Building block | Fitting connection                                                                    | Important rule                                                                                          |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| F01/F06        | Library/catalog; small preference and filter models; extend existing search contracts | Validate rules on the server, store the version, distinguish local and external filter capabilities.    |
| F02            | A shared spoiler rule and episode requirements on community/review content            | Check visibility first, then spoilers; also consider caches, SSR metadata and e-mails.                  |
| F03            | Private episode-bound notes next to the existing title notes                          | Do not take private notes into public cards, search, aggregations or recommendations.                   |
| F04            | Circle, membership, candidate, vote and session                                       | An invitation allows no access to the rest of the private library.                                      |
| F05/F07        | Rating dimensions, template versions and history next to the current title rating     | Exactly one current rating counts towards community aggregates; distinguish correction and new viewing. |
| F09            | Release events and notification subscriptions in the existing worker                  | Stable keys, update instead of duplicate, delivery only with an active subscription.                    |
| F08/F12        | Explainable calculation and economical precomputed signals                            | No automatic access to other people's private libraries; preserve existing aggregation boundaries.      |

All domain actions in the browser stay behind `/api` and shared contracts. Metadata and user data stay separate, and the existing OIDC/session flow is reused. No new microservices are needed for this.

TMDB provider information needs JustWatch attribution. According to the FAQ, a suitable license has to be clarified for commercial TMDB use; do not assume additional data providers as a freely available basis. [Provider terms](https://developer.themoviedb.org/reference/tv-series-watch-providers), [TMDB FAQ](https://developer.themoviedb.org/docs/faq)

Checks per implementation: existing format/type/build checks plus domain tests for rules that are actually new. For F02/F04/F12, visibility and data leaks are critical browser/API cases; for F01/F06 above all selection, filters, persistence and correctness with missing metadata. Migrations must preserve existing data.

## 9. A realistic first expansion cycle

Planning assumption: one person familiar with the project, about 50–60 available development days within three months. Part-time work shifts the calendar accordingly. Decide on the scope anew after each section.

| Section                           | Scope                                                                                                             | Expected result                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Start: 2–3 PD**                 | With 5–8 people, go through their last movie choice, a paused show and their watchlist; show small click dummies. | Check whether the three recommended everyday problems really occur. |
| **First package: 12–18 PD**       | F06 and F01 as a coherent flow, including targeted validation.                                                    | Quickly choose something suitable from your own library.            |
| **Getting back in: 6–9 PD**       | F03, a test with people actually returning; E01 at most as a very small additional attempt.                       | Sensibly resume paused shows.                                       |
| **Reliable protection: 11–17 PD** | F02 with an explicitly limited scope of content types and checks across the affected output channels.             | Consistent spoiler protection for the released areas.               |
| **Branch: 5–8 or 11–16 PD**       | F05 with predominantly personal use **or** F04 with small groups that are already active.                         | A recognizable focus; do not promise both branches at once.         |

The lower to middle range fits the assumed period. With higher effort, the branch is postponed; buffer and bug fixing take precedence over additional features. F07–F12 are a selection pool after that.

Before opening to the public, also close the already documented gaps in complete account deletion and session management. Regardless of feature novelty, this is a practical part of a usable account.

## 10. How to tell whether it works

At the beginning, observed flows and interviews are more meaningful than percentages from a few accounts. The following criteria are proposed goals to check, not results already measured.

- **F01:** Test users arrive at an option they actually chose faster than with their previous list. A click is not yet evidence of a viewing.
- **F03:** Returning users can explain their own position and the next episode; check whether enough notes of their own are created at all.
- **F02:** No leaks in the defined test constellations across all supported output channels; users understand the limits of manual spoiler marking.
- **F04:** A circle makes a choice and organizes another evening. Repeated use is more meaningful than many created circles.
- **F05/F06:** Additional possibilities do not unnecessarily lengthen the simple saving process; saved views are opened again.

If product metrics are added later, only record necessary events and inform users about it. For the first pilot, voluntary feedback and existing data released for this purpose are sufficient.

## 11. Deliberately decide later

- Native mobile apps only once the most important flows carry in the responsive web.
- Automatic scrobbling and synchronization only after a robust import/conflict strategy; existing watch events must not count twice.
- A large AI chat interface or automatic show recaps only after proven demand and with suitable sources. F01 and F03 work without this dependency.
- Books and further media types only after a clear movie/show core; the existing roadmap already provides for the later extension.
- Additional public leaderboards and watch time competitions only with a proven wish. Taleshelf already has rankings and milestones; currently, they create less additional everyday benefit than choosing and getting back in.

**Concrete next decision:** Specify the first implementation package from **F06 + F01**. In parallel, check with a few real users whether **F03** would be used. After that, extend **F02** as a shared foundation for further social use.
