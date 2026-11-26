# Decisões registradas durante a implementação

Este registro preserva, em ordem cronológica, todas as 56 decisões marcadas como `Ruling` no diário de execução, com seus motivos e custos. Inclui as decisões de implementação, a solicitação visual de 24/10 e o tratamento dos pontos que o revisor deixou sem julgamento. O relatório de revisão identifica cada regressão. Nenhum achado menor ficou adiado após reclassificar o bloqueio da dimensão de embeddings como importante.

1. use the existing dedicated clone and feat/platform-ai branch — the approved plan names this workspace, already separate from the earlier project — cost if wrong: move the branch into a worktree without rewriting commits.

2. extract briefs with PowerShell using F1.N headings — upstream scripts require Task N headings and Unix executable bits; keep approved plan wording — cost if wrong: manually verify every brief against its plan.

3. canonical UUID enrollments use academy_course_enrollments — linked production already has academy_enrollments referencing academy_records, absent from the original four migration files; remote history 20261020033235/20261020040635 is now present and confirmed read-only with migration list — cost if wrong: a later compatibility migration, never deleting existing enrollments.

4. prepare F1.2 tests and independent services while Postgres 17.11 downloads — F1.1 SQL/RLS/type completion remains pending and no later task is declared complete before its dependencies — cost if wrong: revise the new services against generated types after DB startup.

5. use node node_modules/typescript/bin/tsc --noEmit for Windows verification — Bun produces .exe/.bunx shims; npx selects unrelated cached tsc instead of the installed TypeScript 5.9.3 even after installation, correcting the earlier linking-race hypothesis — cost if wrong: verification command differs but runs the actual compiler.

6. unmapped legacy assessments require explicit canonical course/class/UUID recipient mapping before new student access — the existing data uses names/language and cannot prove enrollment — cost if wrong: administrator must regularize old assessments; existing records and released results are retained.

7. SDK 7 instructions support only system messages — encode editable preferences as quoted lower-priority data within a fixed system instruction; enforce authorization and human approval in backend tools regardless of model output — cost if wrong: style may be misinterpreted, but no publish/release tool exists to grant those effects.

8. server test files run serially because they share the isolated config state — prevents parallel tests rotating credentials/config while another test executes — cost if wrong: a few seconds of test runtime; UI tests remain independent.

9. carry a successful connectivity test across edits to behavior, permissions, limits or activation — provider/model/dimension/temperature/credential changes always invalidate it; this avoids a circular requirement to retest merely to enable — cost if wrong: overly tight limits may cause a sanitized runtime failure and need adjustment; no authority changes.

10. active monetary caps block if earlier daily spend cannot be bounded or uses another currency — no currency conversion or unknown-spend guess can guarantee the cap — cost if wrong: administrator must reconcile prices/usage or wait for the next day; request/token caps remain active.

11. pin Workflow 5.2.2 rather than 5.2.3 published less than 24 hours ago — preserve bun minimumReleaseAge and use the newest eligible exact release — cost if wrong: newer bug fixes deferred until package ages, then upgrade with integration checks.

12. prepend Workflow after resolving Lovable config and add Nitro only for serve mode — wrapper appends user plugins and installs Nitro only at build time; Workflow needs its HTTP routes in dev — cost if wrong: wrapper upgrade may need revisiting plugin placement; no duplicate build plugins.

13. use Node for local production builds and native Vercel preset for Vercel builds — Workflow depends on Node APIs; Cloudflare-targeted polyfills caused runtime markAsUncloneable failure, and Nitro's npx preview command also fails on Windows — cost if wrong: another hosting runtime needs its own tested durable adapter; Lovable wrapper/UI and Vercel hosting remain intact.

14. count completed domain jobs for generated exams/exercises/analyses/support, separately from provider requests — successful model calls may fail final authorization and do not prove a domain result exists — cost if wrong: counts represent completed tasks, not distinct currently published resources; the overview labels the period and meaning.

15. expose the existing assignment revision in its DTO and add RLS-backed slug lookup — page editors need the actual compare-and-swap revision, and a course URL must work beyond the first page — cost if wrong: small additive contract surface; authorization remains enforced before course details. Both regressions RED -> GREEN 7/7 catalog tests.

16. replace the teacher dashboard/student detail prototypes and student home in addition to the named routes — removing operational fixtures from data.ts would otherwise leave fictitious competency/history/progress screens using those exports — cost if wrong: those pages have simpler real-data layouts until later assessment/recommendation panels are integrated. No data is deleted.

17. add a bounded course roster service for teacher-visible names, with fresh role and assignment checks before and after the private profile lookup — global people lookup is admin-only and profile RLS is self-only; teacher recipient/profile screens need names without broad profile access — cost if wrong: one additional read API; only current scoped enrollment IDs can be disclosed.

18. isolate the live diagnostic by deleting only guarded local mock accounting (loopback 54322; actor fixture-admin, test_connection and fixture-* models, abort if any other reservation exists). Unknown mock spend correctly prevents an active monetary cap; never convert it to zero in product code. Cost if wrong: replay synthetic fixtures; no hosted database touched. Real diagnostic stays globally off, three physical calls max, USD 0.01 daily cap, published catalog rates and actual OIDC.

19. accept the honest external failure as the live-diagnostic evidence and continue F2–F4; no credits purchase or billing change authorized/needed. Cost if wrong: repeat successful connectivity after a funded provider is configured, never claim it already passed.

20. introduce GenerationSource snapshot contract now (originally F2.2) because manual draft publication must prove its source, not merely trust arbitrary source labels. SQL validates exact lesson-version text and hash. Cost if wrong: additive contract revisited with F3 extracted material format; immutable snapshots retained.

21. central scope authorizer checks the original request role through current_setting(role) for service-role actor delegation, matching the existing course helper; authenticated actor equality remains mandatory. Cost if wrong: delegated workers fail closed; full identity/RLS suite retained. After fix 8/8 publication tests green, including direct raw public row/key privacy, future schedule, three immutable update rejections, stale editor and human-session gate (extra RED->GREEN). Whole suite 88/88, pgTAP 90/90, actual TypeScript exit 0.

22. browser generic enqueue is diagnostic-only; each domain endpoint derives private payloads and source/base snapshots before using the shared dispatcher. This prevents a browser from fabricating private generation snapshots. Cost if wrong: new domains must expose a typed server function, not a raw job call. Generation result is unique by job; stale revisions fork instead of overwrite. Full local reset/replay succeeded (synthetic local visual/Auth fixtures replaced; recreate for F2 browser). After replay whole suite 97/97, pgTAP 94/94; actual TypeScript/build passed after latest TS changes. Real SDK, controlled network only; provider live-credit limitation unchanged.

23. add a SQL-only pg_cron deadline sweep (100 expired rows/minute, SKIP LOCKED) alongside Workflow to cover a crash between attempt commit and dispatch. No HTTP secrets or AI configuration involved. Cost if wrong: target database needs pg_cron available; installation and real execution confirmed locally.

24. once lesson prerequisites were met for an immutable assessment version, existing attempts/retakes retain that grant; fresh enrollment and published lesson checks still apply. Cost if wrong: changed prerequisites require publishing a new activity version.

25. hide all per-question result items while answer review is disallowed or attempts remain (unless delivery window ended); overall approved score/counts/teacher feedback remain visible. This prevents hints from question-level points or explanations. Cost if wrong: detailed feedback is delayed until the configured review condition. Ready analyses and reviews/items are immutable; a new proposal never changes current_review_id. Unicode blank normalization now matches ECMAScript trim without dropping accents from short answers. Full local migration replay succeeded, whole suite 117/117 after replay; actual TypeScript final exit 0 and Node build passed.

26. existing unavailable official-logo URL made long alt text overlap mobile header; keep original asset and show a plain brand-name fallback only after load failure (no replacement artwork or login.css change). Cost if wrong: fallback typography appears until original asset is restored. Test library now traverses keyset pages rather than assuming the new UUID belongs to the first100 rows.

27. legacy records retained read-only, no new legacy attempts from this screen; cost if wrong: legacy migration required to resume old unpublished activities. F2 report/screenshot persisted; real paid generation still unverified due Gateway zero balance. Final whole-branch review remains after F4.

28. trace exact pinned pdfjs package as server files, Vite SSR external onlypdfjs-dist, standard nitro.config.ts traceDeps pdfjs-dist*. Build runtime RED missing _libs/pdf.worker.mjs despite dev Workflow success ->GREEN standalone package/worker/pages2/text verified by scripts/verify-material-bundle.mjs, Nodebuild exit0. Why: parser dynamically resolves its auxiliary worker and fonts relative to module. Cost if wrong: larger server artifact; only package files preserved, Lovable/Workflow plugins unchanged.

29. failed parsing finishes extraction job with material failed/needs_content metadata, retains private file and error; no model usage and no repeated parsing of corrupt files. Uploaded paths/metadata and ready contents immutable; changed file requires new ID; removal is soft and source access revalidated. Full F3 migration replay deferred to F3 final; no hosted mutation.

30. getSupportTools async Promise<ToolSet> because live permissions require database I/O; consumers await. Cost if wrong: synchronous consumers need adaptation. No paid provider call/hosted mutation.

31. retain established AI SDK7/Workflow/TanStack stack (build-agents explicitly exempts established non-eve stacks). Use ToolLoopAgent plus v4 middleware to meter each physical doGenerate call, bounded by min(5,configured maxToolSteps).

32. assistant answers select exact official excerpts and backend context cards rather than unchecked factual prose; this guarantees model cannot invent grade/price/date/URL. Cost if wrong: less free-form phrasing; adding synthesis later requires an equivalent factual-verification boundary. History DTO revalidates refs and flags, private content columns denied to authenticated raw readers (including own historical grade snapshots).

33. generated tool draft/analysis keys derive worker job+operation+input hash, preserving same-intent recovery; cost ifwrong: identical repeated tool intents within a single message share a job. No live paid chat confirmed; controlled SDK+realDB only.

34. human-confirmed ticket snapshot is immutable evidence shared with support, preserved after later configuration changes; no administrator access to source conversation is granted. Why: explicit sharing must remain reviewable as a support request, unlike regenerated assistant context; cost ifwrong: additional redaction/retention policy required. Bound 20 shared messages/100 platform replies. No external messages sent.

35. add /atendimentos requester route so human replies are reachable for every role (plan named admin route only); backend owner/admin checks unchanged.

36. teacher-facing index-status API exposes only current configuration version plus scoped index/job metadata, since full AI configuration remains admin-only. Cost ifwrong: these additive API/route surfaces require maintenance; no credentials exposed.

37. serialize all shared-database app/pgTAP checks, not merely heavy CPU builds; cost ifwrong: longer wall time. No remote mutation.

38. capture verified source actor/version through AFTER INSERT academy_lesson_versions trigger because authenticated academy_save_catalog is the protected direct API and commits its immutable snapshot in the same transaction. Raw browser writes remain denied. Attempt event actor is student but analysis job actor must be derived from assessment_versions.created_by with fresh teach scope. Cost ifwrong: publisher changes require explicit responsibility transfer.

39. recorded published versions generate five-question exam drafts; ended live versions generate five-question exercise drafts with standard editable F2 rules. Why: existing automation configuration only has booleans; no question format settings. Cost ifwrong: teacher edits generated defaults or later config adds format choices. No automatic publication/release. Installed Workflow5.2.2 workflows/steps/start/local docs read before changes.

40. attempt event version is immutable published activity version, not mutable attempt revision; why: human review must not create another submission event; cost ifwrong: add separate attempt sequence metadata.

41. disabled-at-capture events remain skipped after enabling, preventing retroactive spend; cost ifwrong: explicit manual request needed for older lessons. New version of ended live content produces a new versioned draft opportunity so missing-text complement can be processed. F4.2 stale F2 worker token audit recorded in design.

42. native PowerShell equivalent of task-done uses existing isolated common ledger and actual logged final suites, because skill shell tooling assumes bash and distinct per-plan workspace contrary to legacy common-ledger ruling; cost ifwrong: scripts cannot infer task completion without ledger inspection.

43. replace prototype live-room and student live-list pages with canonical authorized lesson records, confirmed server-clock ending and official encounter URL; no invented participants or conferencing service. Cost ifwrong: old browser-only demo rooms no longer displayed. Persistent recipient-only notifications, unified keyset-paged job/event feed and current access checks; header poll read-only. Automation checkboxes now editable separately from manual tool permissions.

44. remove reproduced fictitious admin metrics; use exact authorized persisted counts and unknown financial/presence because payment/attendance integrations excluded. Cost ifwrong: these metrics need official integrations later.

45. exclude generatedbundles/runtime/scratchfolders from ESLint; initialcommandtraversedpackageddeploymentdependenciesandwasstoppedonlyverifiedownPID. Source-onlylint15942prettiererrors265files,162modifiedand103untouched. Formatbranchfiles, then separatelyverifybaselineerrors ratherthan weakenrules. Cost ifwrong: generatedcodeisskipped, source remains checked.

46. preserve these existing non-AI migrations in local history and rerunfullreplay/tests, rather than repair/delete hostedversions. Cost ifwrong: additionalexistingfeaturesenterlocalfixtures; remoteeffects remainunchanged. Default notification/LiveKit switchesfalse andVaultsecretdata notcopied; noexternalmessageorpaidprovider request. GitHubmainstillbasee0044feverifiedviaGHandfetchedwithper-commandGHcredentialhelper; originalGCMfetchwouldwaitinteractively, stoppedonlyitsverifiedprocesstreeandusedexistingCLIauthwithoutchangingkeyring. GlobalESLintbase9341errors136files; formattedbranchcurrent6452errors100untouchedfiles, exactmessagecomparisonshows0newerrors.

47. retainpre-existingstyleerrorsoutsidebranchinstead offormat100unrelatedpages; reportlintnonzeroexplicitly. Cost ifwrong: repositorylintremainsnotgloballyclean; newbranchsourcehasnoerrorregression.

48. reuse AppShell and add /minha-assinatura plus /planos, read only own persisted enrollment/plan data; do not infer billing interval, live quota, renewal or payment from the screenshot. Cost if wrong: explicit commercial integration/schema needed later. 3 targeted tests passed after local Docker restarted; actual TypeScript0 and new-file ESLint0; real local Auth/HTTP and desktop/mobile screenshots. Original five Important review fixes remain pending; no approval or hosted write introduced.

49. promote reduced embedding diagnostic from Minor to Important because mandatory validation blocks an otherwise valid configured dimension and therefore prevents enabling the product; default-dimension success does not remove that user effect. Cost if wrong: one additional bounded parameter regression test. Review declined to judge: paid provider quality/success remains unverified (zero Gateway balance); Vercel/hosted migration runtime remains unverified until authorized deployment; existing Brevo/LiveKit external delivery remains untested because no email/session/financial action authorized. Preserve these limits, do not claim live success. One fix pass in progress; targeted RED->GREEN: actual stale extraction 3paths +suite27; general worker lessons/materials +scope revocation suite17; material publish/edit/end sources/blob/index/outbox suite10; atomic chat crash/rollback/duplicates suite13; legacy read adapters session RLS/version hash/regularization/private recording suite5; reduced embedding probe suite4. Whole-suite gate still pending.

50. paid-provider quality/success declined by reviewer remains unverified; no funded successful generation exists and Gateway last observed zero, so leave AI off until actual connection succeeds — cost if wrong: repeat live diagnostic with a funded configured provider.

51. hosted deployment/migration runtime declined by reviewer remains unverified until integration choice and current remote audit; CLI refresh check now401 and MCPpermissiondenied — cost if wrong: publishing without fresh history could conflict, therefore do not publish yet.

52. Brevo delivery and external LiveKit sessions declined by reviewer remain outside this verification; preserve hosted schema and read access but do not send email/start sessions — cost if wrong: external capabilities still need separate operational checks.

53. provide a session-RLS legacy read archive with explicit version identity and regularization instead of inferring canonical courses, memberships or AI source eligibility from free-form legacy data — cost if wrong: administrator manually regularizes legacy content for new AI operations.

54. retain immutable blobs and historical material sources through new per-version bindings — cost if wrong: additional metadata/source rows per lesson version.

55. scope SUPABASE_PROFILE=supabase to child command processes to avoid saved-profile parsing failure in CLI Go bridge; no saved profile/keyring change — cost if wrong: custom profiles need their own explicit selection.

56. allow15s only for existing cold analyze_answers database integration (observed9.5s under full startup, isolated0.84s), preserving all assertions and production timeouts — cost if wrong: genuine test hangs take10s longer to report.

57. After the authorized CLI login refresh on 24 October, read project health and migration history again. Preserve six additional already-hosted migrations byte-for-byte, including subscriptions, catalogue refresh, disabled new trials and admin-only legacy exercises. Cost if wrong: extra existing features enter local fixtures; no hosted schema, billing or records are changed by this import.

58. Prefer the actual subscription over canonical enrollment metadata on the student page. Use the stored contracted quota and count the current São Paulo subscription month, while labeling catalogue prices explicitly. Keep historical payment and payment method unknown. Cost if wrong: historical contract pricing needs its own authoritative field later.

59. Preserve hosted admin-only legacy authoring through service-only server wrappers that derive the authenticated actor and recheck the admin role in SQL. Keep canonical teacher authoring unchanged. Cost if wrong: teachers must use canonical assessments or request admin assistance for legacy drafts.

60. Read the student's official subscription in AI plan facts with its stable text ID; leave historical price null. Preserve the existing master/read_plan gates, own-actor query and persisted-card redaction. Cost if wrong: historical price questions require billing evidence, not the current catalogue.

61. Show the existing enabled plan catalogue without initiating checkout, trial creation, renewal or payment. Do not infer canonical memberships from subscription benefits or legacy free-form data. Cost if wrong: canonical access regularization and payment activation remain separate work.
