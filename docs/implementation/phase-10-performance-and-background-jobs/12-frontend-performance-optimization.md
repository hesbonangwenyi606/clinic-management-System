# Frontend performance optimization

The shared visible-tab polling helper waits for each request to settle before scheduling the next poll, clears pending timers when the document becomes hidden and resumes when it becomes visible. A request already in flight when the tab becomes hidden can finish. Component cleanup aborts the request. Both flows stop on authentication or authorization failure and increase the normal five-second delay up to 30 seconds on temporary failures.

| Workflow                             | Phase 9 source behavior                                                                                    | Phase 10 source behavior                                                                                                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reception notifications              | Five-second polling continued in hidden tabs. Alerts were appended until staff dismissed them.             | Five-second polling while visible. The API returns up to 25 alerts and the client buffers at most 50. Polling preserves the cursor and waits when the next page could overflow the buffer.                 |
| Consultation payment                 | Five-second polling continued while the checkout was pending. The status request could query the provider. | The API observes durable state. Polling runs for a pending attempt on a mounted, visible consultation screen and ends at terminal status. The existing operation reference supports resuming after reload. |
| Employee invitation and verification | The UI reported immediate delivery outcomes.                                                               | The UI reflects accepted queue work separately from immediate delivery outcomes.                                                                                                                           |

The server excludes passive polling from idle-session renewal. The API client keeps its no-store setting and checks the session generation before accepting a response. Reception notification state is keyed to the staff account. TanStack Query keys include the account scope and the session provider clears query state on account transitions.

The existing desk-data hook debounces directory search by 300 ms, passes cancellation signals and separates summary keys from search terms. This phase preserves the existing read freshness, mutation retry policy, routes and bundle structure.

## Browser measurement coverage

| Workflow                 | Equivalent request counts | Equivalent transfer bytes and JavaScript | Equivalent loading time |
| ------------------------ | ------------------------- | ---------------------------------------- | ----------------------- |
| Cold login and dashboard | Unavailable               | Unavailable                              | Unavailable             |
| Patient directory        | Unavailable               | Unavailable                              | Unavailable             |
| Encounter chart          | Unavailable               | Unavailable                              | Unavailable             |
| Laboratory queue         | Unavailable               | Unavailable                              | Unavailable             |
| Consultation payment     | Unavailable               | Unavailable                              | Unavailable             |
| Financial reports        | Unavailable               | Unavailable                              | Unavailable             |
| Patient portal           | Unavailable               | Unavailable                              | Unavailable             |

Polling cadence and hidden-tab scheduling are code properties. The service benchmark reports serialized response sizes. Functional Chromium milestones cover browser actions and do not measure comparable before-and-after page performance.

### Phase 10 warm-browser observations

The existing Chromium workflow collected these Resource Timing counts on the compiled host while exercising responsive layouts in an authenticated staff session. JavaScript transfer sums include cached entries, which can report zero transfer size. The measurements exclude a comparable Phase 9 run and cold-page timing.

| Route      | API resource entries | JavaScript resource entries | JavaScript transfer bytes |
| ---------- | -------------------: | --------------------------: | ------------------------: |
| Dashboard  |                    6 |                          15 |                         0 |
| Patients   |                    6 |                          16 |                     8,750 |
| Laboratory |                    4 |                          18 |                         0 |
| Pharmacy   |                    3 |                          18 |                       472 |
| Admissions |                    3 |                          18 |                       472 |
| Billing    |                    4 |                          18 |                         0 |
