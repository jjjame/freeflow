# Free mobility and yoga: decisions

## Decisions

D1. Build a free, content-discovery web app for general adults seeking guided mobility, stretching and yoga routines. It helps users find and start a suitable video without searching YouTube themselves. It is not a medical diagnosis, treatment or rehabilitation product. (purpose, users, scope)

D2. Maintain an allowlist of well-regarded YouTube channels. Import video metadata automatically and use configured routine-classification rules to identify clear routine candidates; unrelated or uncertain uploads remain drafts for admin review. (content, roles)

D3. Every video, including the initial catalog and all future imports, requires admin review before publication. Automatic import and classification prepare drafts; they do not publish videos. Admins can correct metadata and tags, publish, unpublish and remove content from circulation. (content, roles, lifecycle)

D4. Prefill body focus, discipline, experience level and equipment using channel defaults and deterministic title/description rules. Leave uncertain values unspecified rather than guessing. Videos with unspecified values remain in unfiltered search but are excluded from filtered results that require a known value. Admins can correct all generated tags. (rules, content)

D5. Use official YouTube playback with creator attribution and links to the source. Do not download, rehost or modify YouTube videos. YouTube may display its own advertising; the product itself has no ads or subscriptions in V1. (integrations, business)

D6. Include these core V1 flows: keyword search, combined filters, catalog results, routine details, creator attribution, embedded YouTube playback and a personalised daily recommendation. Add local favourites and share/copy links. (core flows, scope)

D7. Support hierarchical body-focus tags, from general selections such as full body and upper/lower body to specific regions including shoulders, back, lower back, hamstrings, legs and arms. A video may have multiple body-focus tags. (rules, filters)

D8. Support duration filtering and display each video's exact duration. Choose the duration ranges from the actual catalog distribution rather than committing to the initial example ranges now. (rules, filters)

D9. Also support discipline (mobility, yoga, stretching or combination), experience level, equipment and channel filters in V1. Base experience and equipment tags on editorial values, not medical or therapeutic claims. (rules, filters)

D10. Do not require public-user accounts. Store public preferences, favourites and daily-recommendation state in local browser storage. Clearing browser storage loses that data, and V1 does not synchronise it across devices. (access, data, privacy)

D11. Use a server-side database for shared channels, videos, tags and publication state. Require protected login for catalog administrators only. (data, access, security)

D12. Offer one stable personalised daily video per local calendar day. Keep it stable on revisit, avoid recently suggested videos where local state makes that possible and let the user request another suggestion. With no saved preferences, use a general curated pool. Never silently ignore active preferences; when nothing matches, explain that and offer a clear way to adjust them. (daily flow, failure behaviour)

D13. Launch with approximately 100 reviewed videos. No fixed visitor, concurrency or capacity target is established yet; revisit capacity before growth. (scale, launch)

D14. Launch as a responsive, installable web app first. Keep iOS and Android as later distribution targets using Capacitor rather than making native app-store releases part of V1. YouTube playback requires connectivity and offline video is not promised. (platform, scope)

D15. Use SvelteKit with TypeScript as the preferred application stack for technical design. Do not introduce React by default. Validate the detailed architecture, server/API boundaries and future Capacitor packaging path during Design. (platform)

D16. Publish source to GitHub and deploy from GitHub to Railway. Establish a production build, automated formatting, linting and other project checks before live deployment. (operations, quality)

## Assumptions (not confirmed by the user)

A1. V1 has an English-language interface. Language filtering is unnecessary unless the curated catalog becomes multilingual.

A2. Keyword search covers at least routine titles and channel names. Public routine URLs are shareable and suitable for search-engine indexing.

A3. Selecting a general body-focus value includes routines tagged with its more specific descendants. Multiple values within one filter facet broaden that facet, while different facets combine as additional requirements. Filter state is represented in the URL so results can be shared.

A4. Exact duration-range boundaries remain unset until the initial catalog has been audited. The specification and tests will use explicit configured boundaries once that inventory exists.

A5. Removed, private, unavailable or embedding-disabled YouTube videos show a clear playback/unavailability state and are excluded from daily recommendations. Routine metadata refreshes help admins detect and unpublish stale entries.

A6. Loading or playing YouTube content can disclose browser/network information to Google. V1 will include an appropriate privacy notice and use YouTube's privacy-enhanced embed option where feasible. No server-side health profile or public-user account data is collected.

A7. No custom product-analytics tracker is required for V1. Operational monitoring and any metrics supplied by YouTube or the hosting platform are sufficient unless separately approved.

A8. Public pages and controls will be mobile-first, keyboard accessible and screen-reader considerate. YouTube caption availability varies by source video and is not guaranteed by this product.

A9. A small trusted admin team is sufficient; V1 needs no granular editorial roles, approval chains or public creator submissions.

A10. The small public launch has no contractual availability or performance SLA. No fixed public launch deadline has been supplied.

A11. Routine operational monitoring, database backups, restore testing, secret management and deployment health checks will be specified during Design without expanding the user-facing scope.

A12. The catalog and YouTube playback are online experiences. PWA installability does not imply an offline catalog or offline video mode in V1.

## Deferred / out of scope

- Exact production duration-range boundaries: later, after auditing the initial catalog and before implementing duration filters.
- Optional public accounts and cross-device synchronisation: later.
- A recently watched page and broader watch-history features: later; limited local state for daily suggestions is still part of V1.
- Intensity and language filters: later, if consistent catalog metadata supports them.
- Native iOS and Android applications through Capacitor: later, after the web app is satisfactory.
- Native push notifications, purchases and other native plugins: later, only for concrete needs.
- Structured multi-day programmes, progress tracking, streaks, comments, ratings and social features: later.
- Public creator submissions and granular editorial workflows: later.
- AI-assisted classification or tagging: later, only if deterministic rules and admin review prove insufficient.
- Future monetisation beyond the free V1 product: later and undecided.
- Numerical traffic, concurrency and capacity targets: later, before material growth or a high-traffic launch.
- Downloading, rehosting or enabling offline playback of YouTube videos: never under the current product model.
- Medical diagnosis, injury-treatment claims or rehabilitation positioning: never under the current product boundary.
