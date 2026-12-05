# Frontend architecture

`app/layout.tsx` owns global styles and providers. The Server Component at `app/(clinic)/layout.tsx` mounts a persistent client workspace. The root route retains email-link entry points. The `[section]` page validates supported staff and portal destinations. The workspace selects its work area from the URL and loads browser identity from NestJS. Role-protected links can be opened directly and restored through browser history.

`features/workspace` owns navigation, account state and the existing consultation/desk coordination. `features/auth` owns the new sign-in form. `features/departments` owns status policy. Other workflow components remain in `app` behind lazy imports. Staff and portal render distinct navigation surfaces inside the clinic route group. Authentication and portal do not yet have independent App Router layouts. This is an incremental routing migration and the shared workspace remains large.

```mermaid
flowchart TD
    Root["Next.js root layout"] --> Query["Query provider"]
    Query --> Clinic["Persistent clinic route layout"]
    Clinic --> Workspace["Authenticated workspace"]
    Workspace --> Auth["Sign-in and email action forms"]
    Workspace --> Staff["Staff work areas and records"]
    Workspace --> Portal["Patient portal"]
    Staff --> API["NestJS cookie API"]
    Auth --> API
    Portal --> API
```

## Phase 6A

The clinic-wide layout was superseded by independent authentication, staff and patient route groups. See the [Phase 6A closeout](12-final-architecture-closeout.md).
