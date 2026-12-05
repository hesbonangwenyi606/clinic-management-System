# Before and after

| Measure                  | Baseline                         | Phase 6                                              |
| ------------------------ | -------------------------------- | ---------------------------------------------------- |
| Working navigation       | State in the root screen         | URL-derived work areas in a persistent clinic layout |
| Text source              | 26 TS/TSX/CSS files, 8,576 lines | 36 TS/TSX/CSS files, 11,287 lines                    |
| Largest workspace module | Root page, 2,277 lines           | Client workspace, approximately 2,280 lines          |
| Client boundaries        | 16 declared client modules       | 18 declared client modules                           |
| Selected server state    | Effect-managed                   | Cancelable department and portal queries             |
| Status filters           | Blank values sent                | Valid values sent                                    |
| Frontend tests           | 0                                | 6 API, route and filter tests                        |
| Database migrations      | 26                               | 26                                                   |

The isolated baseline build reported 133 kB at the root in 72.6 seconds. Next reports 103 kB first-load JavaScript for the new route entries. This number excludes chunks fetched after the Suspense boundary reveals the client workspace and should not be used to claim a real-world reduction against the previous route. Request and render profiling across roles remains outstanding. Moving the workspace exposes its navigation responsibilities without resolving all of its coupled form and clinical state.

Expansion of previously compact source into standard formatting accounts for a substantial share of the line increase. Zero web ESLint findings were reported. The formatting gate still identifies 32 remaining unchanged legacy files.

## Phase 6A

The closeout report adds route-entry measurements after decomposition. See the [Phase 6A closeout](12-final-architecture-closeout.md).

| Measure                 | Starting Phase 6 workspace                      | Phase 6A                                                                                                                              |
| ----------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Main client owner       | 2,279-line shared workspace                     | 393-line staff shell, 358-line authentication screen, 312-line patient desk, 263-line dashboard and an independent consultation owner |
| Route layout            | One clinic group with a dynamic work-area route | Independent authentication, staff and patient layouts with 25 explicit page entries                                                   |
| Source                  | 36 TS, TSX and CSS files, 11,287 lines          | 75 TS, TSX and CSS files, 11,902 lines                                                                                                |
| Declared client modules | 18                                              | 33                                                                                                                                    |
| Frontend tests          | Six                                             | Seven, including rejection of late responses from another account                                                                     |
| Formatting exceptions   | 32                                              | 30 unchanged legacy files                                                                                                             |

The additional route files are server components. The client file count grew with feature ownership and extraction of interactive boundaries. The employee and department components still contain their cohesive workflows. The staff layout only owns navigation, presentation and session access.
