<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep the student-home visual layout scoped under the academy classes in the global stylesheet, so reference proportions can be adjusted without changing shared UI components.
- All student, teacher and admin pages render inside `src/components/vyron/AppShell.tsx` (role-based menu) and reuse `vyron/ui.tsx` pieces — keeps the whole platform one visual system.
- Platform data (students, rooms, bookings, assessments, attempts) is persisted in the connected Supabase project through server functions in `src/lib/platform.functions.ts`; `src/components/vyron/store.ts` hydrates from the database and mirrors mutations. `data.ts` keeps only static course/lesson content (images, catalog, modules, skills).
- Shared smartphone navigation uses the AppShell bottom bar and accessible menu sheet; responsive academy styles and labeled table rows adapt every role without changing desktop layouts.
- Prebundle shared Radix dialogs, assessment popovers/switches and calendar/date dependencies before navigation, and reject outdated Vite dependency requests — prevents on-demand optimization invalidating modules in open previews or mixing React instances.
- Use the shared Certificate document for certificate thumbnails and full previews so student screens always display the same document and record details.
- Account roles live in protected user_roles rows; platform RPCs validate bearer identity and use owner-scoped RLS or explicitly authorized privileged writes, never browser identity keys.
- Signed-in content lives under the client-only _authenticated route gate; the public root and /auth show the shared LoginScreen, with profile/session state centralized in AuthProvider.
- Login styling is isolated in login.css and uses the official logo unchanged with an imported office background, preserving shared academy proportions.
- AI assessment generation runs in `src/lib/assessment.functions.ts` (server function, structured output) — keeps the AI key on the server.
- Assessment routes reuse `AssessmentWorkspace` and `StudentAssessments`; rules live in `assessment-model.ts` and attempts through the database-backed store — keeps authoring and completion centralized with backward-compatible URLs.
- Saving revisions of published assessments creates a separate draft instead of mutating the live document — preserves questions and grades for ongoing student attempts.
