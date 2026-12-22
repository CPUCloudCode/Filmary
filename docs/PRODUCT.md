# Project: Taleshelf — Your Stories. Your Universe.

## 1. Vision

Build **Taleshelf**, a premium, modern, full-stack social entertainment tracking platform for movies and TV shows.

The primary inspiration is **AniList.co**, especially its user experience, information architecture, list management, profile customization, statistics, and tracking capabilities.

Combine the best aspects of:

- **AniList:** Comprehensive media tracking, user profiles, custom lists, progress tracking, scoring, statistics, and social discovery.
- **Letterboxd:** Movie diaries, reviews, activity feeds, lists, and social interaction.
- **TMDB:** Comprehensive movie, TV show, season, episode, cast, crew, and metadata integration.

Do not create a basic movie database or a generic streaming-service clone.

Build a polished, scalable, community-driven product with its own visual identity and architecture.

The initial scope focuses on **movies and TV shows**. Books and other media types may be added later without requiring a complete architectural redesign.

## 2. Technology Stack

Use a modern, maintainable, production-oriented stack.

### Frontend

- Next.js with App Router
- React and TypeScript (strict mode)
- Tailwind CSS
- shadcn/ui and Radix UI primitives
- Lucide icons
- TanStack Query for server-state management where appropriate
- React Hook Form and Zod for forms and validation
- Framer Motion / Motion for subtle animations
- Responsive, mobile-first layouts
- Accessible components and keyboard navigation

### Backend

- TypeScript
- NestJS with a modular architecture
- REST API with OpenAPI documentation
- Prisma ORM
- PostgreSQL
- Redis for caching, rate limiting, and background-job infrastructure
- Background workers for metadata synchronization and asynchronous processing

### Authentication

- Dedicated, independently deployable Identity Provider
- OAuth 2.0 / OpenID Connect
- Authorization Code Flow with PKCE
- Secure session handling using HttpOnly cookies where applicable
- Email/password authentication, verification, password reset, and optional passkeys
- Optional Google and other social logins through federation
- Role-based authorization

Prefer an established, standards-compliant OIDC provider rather than implementing OAuth/OIDC protocols or password security from scratch.

### Infrastructure

- Docker and Docker Compose
- Environment-based configuration
- Structured logging
- Database migrations
- Automated tests
- GitHub Actions CI
- Production-ready deployment configuration

Use a **pnpm monorepo with Turborepo**.

Suggested structure:

```text
taleshelf/
├── apps/
│   ├── web/
│   ├── api/
│   ├── worker/
│   └── identity/
├── packages/
│   ├── ui/
│   ├── database/
│   ├── contracts/
│   ├── config/
│   └── utils/
├── infrastructure/
│   ├── docker/
│   └── deployment/
├── docs/
├── .github/workflows/
└── README.md
```

Maintain clear boundaries between frontend, backend, authentication, persistence, and external integrations.

## 3. Design Direction

Create a recognizable, premium visual identity.

The UI should feel like a next-generation AniList rather than a conventional movie streaming platform.

### Design Principles

- Dark mode first, with optional light mode
- Deep charcoal and near-black surfaces
- Carefully selected violet, indigo, or electric-blue accents
- Elegant typography and consistent spacing
- Beautiful media artwork and poster grids
- Refined hover states and microinteractions
- Modern cards, tabs, filters, and dashboards
- Skeleton loaders, meaningful empty states, and polished error handling
- Responsive navigation with an excellent mobile experience
- High information density without visual clutter

Avoid:

- Generic SaaS dashboard aesthetics
- Excessive gradients or glassmorphism
- Oversized, repetitive hero sections
- Inconsistent components
- Unnecessary animations
- Copying AniList branding or proprietary assets

### Core Navigation

- Discover
- Movies
- TV Shows
- My Library
- Activity
- Community
- Profile

Provide powerful global search with keyboard shortcuts.

## 4. Movie and TV Tracking

Tracking is the heart of the platform.

### Movies

Support:

- Planning to Watch
- Watching (optional)
- Completed
- On Hold
- Dropped
- Rewatching

Each movie entry should support:

- Personal rating
- Watch date and diary entries
- Rewatch count and history
- Private notes
- Public reviews
- Favorite status
- Custom tags
- Visibility settings
- Custom list assignments

Support multiple viewing events for the same movie.

### TV Shows

Support:

- Planning to Watch
- Watching
- Completed
- On Hold
- Dropped
- Rewatching

Each show should support:

- Current season and episode progress
- Individual episode completion
- Episode ratings
- Season ratings
- Overall show ratings
- Watch dates
- Rewatch tracking
- Personal notes and reviews
- Custom lists and tags

Tracking must be possible at show, season, and episode level.

Users should be able to mark individual episodes, entire seasons, or entire shows as watched.

Progress must remain consistent when new seasons or episodes are added.

Handle specials, unaired episodes, missing metadata, and ongoing series carefully.

## 5. TMDB Integration

Use the official TMDB API as the primary metadata provider.

Integrate:

- Trending movies and TV shows
- Popular and top-rated titles
- Upcoming movies
- Currently airing and upcoming TV shows
- Genres
- Cast and crew
- Seasons and episodes
- Images and backdrops
- Trailers
- Recommendations and similar titles
- Release dates
- Watch providers where available

### Integration Requirements

- Keep TMDB credentials server-side
- Implement a dedicated TMDB provider adapter
- Use server-side caching and appropriate cache invalidation
- Respect API rate limits
- Handle retries and failures
- Support background metadata refresh
- Preserve external TMDB IDs
- Support regional and language preferences
- Follow TMDB attribution, API usage, and image licensing requirements

Use a **local metadata database** for normalized application entities.

Never use TMDB as the storage system for personal tracking information.

User-generated information must remain independent from external metadata.

Design a provider abstraction that allows additional metadata sources later.

## 6. Personal Library

Build an AniList-inspired library management experience.

### Library Views

- Grid view
- Compact list view
- Detailed table view

### Filters

- Media type
- Tracking status
- Genre
- Release year
- Personal rating
- Community rating
- Watch progress
- Runtime
- Streaming availability
- Custom tags

### Sorting

- Title
- Release date
- Date added
- Date completed
- Personal rating
- Popularity
- Last activity

Support bulk actions, custom sections, and saved filter presets.

The library must remain fast even with thousands of entries.

## 7. User Profiles

Create highly customizable public profiles inspired by AniList.

Profiles should contain:

- Avatar and banner
- Username and biography
- Favorite movies and TV shows
- Current watching activity
- Recently completed titles
- Public lists
- Reviews
- Followers and following
- Personalized statistics
- Activity history
- Optional profile customization

Support privacy controls for profiles, individual lists, ratings, and activity.

Usernames must have unique, human-readable profile URLs.

## 8. Statistics and Analytics

Statistics should be a major product differentiator.

### General Statistics

- Total movies watched
- Total episodes watched
- Total watch time
- Average and median personal rating
- Completed series
- Most watched genres
- Most watched years
- Monthly and yearly activity
- Rewatch statistics

### Advanced Analytics

- Rating distribution
- Genre preferences
- Favorite directors and actors
- Watching streaks
- Watching trends over time
- Year-in-review dashboard
- Personal milestones
- Comparisons between users

Create beautiful, interactive charts and visualizations.

Use clearly defined calculation rules to avoid double counting, especially for TV episodes and rewatches.

## 9. Social Features

Build a social layer around media discovery and personal activity.

Support:

- Following users
- Activity feeds
- Likes
- Comments
- Public reviews
- Spoiler tags
- Custom public lists
- List sharing
- Profile sharing
- User-to-user compatibility
- Community ratings
- Optional notifications

Implement privacy and moderation controls from the beginning.

Avoid making the social layer mandatory for users who only want private tracking.

## 10. Discovery and Recommendations

Create a rich discovery experience.

### Discover Page

Include:

- Trending movies
- Trending TV shows
- Popular this week
- Top rated
- Upcoming releases
- Currently airing shows
- Recently released episodes
- Genre collections
- Personalized suggestions

### Search

Support:

- Movies
- TV shows
- People
- Users
- Public lists

Implement autocomplete, filters, sorting, and paginated results.

### Recommendations

Start with deterministic, explainable recommendations based on genres, ratings, and viewing history.

Design an extensible recommendation service so more advanced recommendation models can be introduced later.

Do not make AI services a dependency of the initial MVP.

## 11. Data Architecture

Design a normalized and extensible PostgreSQL schema.

Potential entities include:

- User
- UserProfile
- Media
- Movie
- TVShow
- Season
- Episode
- ExternalMediaReference
- MediaGenre
- Person
- Credit
- UserMediaEntry
- EpisodeProgress
- WatchEvent
- Rating
- Review
- CustomList
- CustomListItem
- Follow
- Activity
- Comment
- Notification

These are conceptual entities, not a requirement to create one database table for every name.

Design the final schema to avoid unnecessary duplication and ambiguous relationships.

### Important Rules

- Separate external metadata from user data.
- Keep authentication identity separate from application profile data.
- Use stable internal identifiers.
- Store TMDB IDs as external references.
- Support future media types without overengineering the MVP.
- Model multiple watch events correctly.
- Support transactional progress updates.
- Prevent duplicate library entries where inappropriate.
- Define explicit delete and privacy behavior.
- Add suitable indexes and constraints.

Plan for a future Books integration without implementing it now.

## 12. Security and Identity

Identity must be treated as a separate bounded context.

The application backend must not store user passwords.

Use the identity provider as the source of authentication identity and map its stable subject identifier to internal user records.

Requirements:

- OIDC discovery
- Authorization Code + PKCE
- Secure token validation
- Proper issuer and audience checks
- Role-based authorization
- Secure cookie and session configuration
- CSRF protection where applicable
- Rate limiting
- Input validation
- CORS restrictions
- Secrets management
- Audit logging for sensitive operations
- Account deletion and data export
- GDPR-conscious privacy defaults

Never expose administrative identity-provider APIs directly to the browser.

## 13. Quality and Developer Experience

Apply production-quality engineering standards.

- Strict TypeScript
- Clear modular architecture
- Shared contracts where useful
- Reusable UI components
- Consistent error handling
- Centralized configuration
- Database migrations
- Seed data
- Unit tests
- Integration tests
- End-to-end tests for critical flows
- API documentation
- Logging and health checks
- No hardcoded credentials
- No fake production data paths
- No placeholder implementations presented as complete features

Favor straightforward, maintainable solutions over unnecessary abstraction.

## 14. Implementation Strategy

Do not attempt to build every feature simultaneously.

### Phase 1 — Foundation

1. Initialize monorepo.
2. Configure applications and shared packages.
3. Configure PostgreSQL and Prisma.
4. Establish design system.
5. Integrate dedicated OIDC identity service.
6. Implement user provisioning and profiles.
7. Add Docker development environment.
8. Establish linting, formatting, testing, and CI.

### Phase 2 — Functional MVP

1. Implement TMDB integration.
2. Build movie and TV discovery.
3. Build detail pages.
4. Implement library management.
5. Implement movie tracking.
6. Implement season and episode tracking.
7. Implement personal ratings.
8. Build user dashboard and basic statistics.

### Phase 3 — Social Platform

1. Public profiles.
2. Following system.
3. Reviews.
4. Activity feeds.
5. Custom lists.
6. Notifications.

### Phase 4 — Advanced Features

1. Advanced analytics.
2. Personalized recommendations.
3. Watch diary.
4. User compatibility.
5. Annual statistics.
6. More customization and accessibility improvements.

### Phase 5 — Future Extensions

1. Additional metadata providers.
2. Books support.
3. Import and export capabilities.
4. Progressive Web App enhancements.
5. Optional mobile applications.

## 15. First Execution Task

Start by analyzing the complete requirements and designing the technical foundation.

Before implementing feature pages:

1. Propose and justify the final architecture.
2. Define module boundaries and dependencies.
3. Design the database schema.
4. Explain the identity and authentication flow.
5. Define the TMDB integration and caching strategy.
6. Establish the monorepo structure.
7. Create a phased implementation plan.
8. Document relevant architectural decisions.

Then implement Phase 1 and establish a working, locally runnable foundation.

The initial deliverable must include:

- A functional monorepo
- Running frontend and backend
- Working PostgreSQL integration
- A configured identity provider
- Functional login/logout
- User provisioning
- A polished application shell
- Docker-based local development
- Documentation and setup instructions

Use real integrations when credentials are available, and provide clearly documented configuration when they are not.

Do not silently replace missing integrations with mock functionality.

After Phase 1, proceed incrementally, keeping the application functional and testable.

**The goal is to build a real, maintainable entertainment platform — not merely a visually impressive prototype.**
