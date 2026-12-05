# Design system and UI components

Tailwind CSS 4.1.18 uses the matching PostCSS plugin. The clinic token sheet sets light and dark surface, text, border and focus colors. Existing clinical CSS continues to own legacy screens; Tailwind Preflight is omitted to avoid resetting their forms and tables. The shadcn configuration and frontend-local Button establish component conventions. Lucide supplies the sign-in password visibility icon.

Keyboard changes include a skip link, visible focus, active navigation announcements, field-level errors, and release of query errors through live alerts. Legacy dialogs and forms still use their established handling. No formal accessibility compliance assessment was completed.

## Phase 6A

Phase 6A adopted the shared Button and typed result form in the laboratory workflow. See the [Phase 6A closeout](12-final-architecture-closeout.md).
