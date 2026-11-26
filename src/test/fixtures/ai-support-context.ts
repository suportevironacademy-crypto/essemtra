import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { actorFromContext } from "@/lib/ai/policy.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import { getAiConfig, replaceProviderSecret, saveAiConfig } from "@/lib/ai/config.server";
import { aiToolNames } from "@/lib/ai/contracts";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { enrollmentSchema, lessonSchema } from "@/lib/academy/contracts";
import { saveAssessmentDraft, publishAssessment } from "@/lib/assessments/repository.server";
import { startAttempt, finishAttempt, saveAttemptAnswers } from "@/lib/assessments/attempts.server";
import { releaseGrade } from "@/lib/assessments/grading.server";
import { lessonTextSource } from "@/lib/ai/sources.server";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./ai-foundation";
import { draftFixture, audienceFixture } from "./ai-assessments";
export async function supportFixture() {
  await configureLocalServerEnvironment();
  const context = async (userId: string): Promise<AiPolicyContext> => {
    const supabase = await localFixtureClient(userId);
    return {
      actor: await actorFromContext({ userId, supabase }),
      supabase,
      execution: { mode: "session" },
    };
  };
  const admin = await context(ids.admin),
    teacher = await context(ids.teacher),
    service = await localFixtureClient(ids.admin, "service_role");
  const created = await service.auth.admin.createUser({
    email: `support-${randomUUID()}@vyron.test`,
    email_confirm: true,
  });
  if (created.error || !created.data.user) throw Error("Local support identity failed.");
  const userId = created.data.user.id;
  expect(
    (
      await service
        .from("user_roles")
        .upsert({ user_id: userId, role: "aluno" }, { onConflict: "user_id,role" })
    ).error,
  ).toBeNull();
  const student = await context(userId),
    courseId = randomUUID(),
    moduleId = randomUUID(),
    classId = randomUUID(),
    lessonId = randomUUID();
  await saveCatalogEntity(admin, {
    entity: "course",
    expectedRevision: 0,
    record: {
      id: courseId,
      slug: `support-${courseId}`,
      title: "Curso oficial de contexto",
      language: "Português",
      level: "A1",
      description: "",
      status: "published",
      revision: 1,
    },
  });
  await saveCatalogEntity(admin, {
    entity: "module",
    expectedRevision: 0,
    record: { id: moduleId, courseId, title: "Módulo oficial", position: 0, revision: 1 },
  });
  await saveCatalogEntity(admin, {
    entity: "class",
    expectedRevision: 0,
    record: { id: classId, courseId, title: "Turma de contexto", status: "active", revision: 1 },
  });
  await saveCatalogEntity(admin, {
    entity: "assignment",
    expectedRevision: 0,
    record: {
      id: randomUUID(),
      courseId,
      classId: null,
      teacherUserId: ids.teacher,
      active: true,
      revision: 1,
    },
  });
  const startsAt = new Date(Date.now() + 86400000).toISOString();
  const lesson = lessonSchema.parse(
    await saveCatalogEntity(admin, {
      entity: "lesson",
      expectedRevision: 0,
      record: {
        id: lessonId,
        courseId,
        moduleId,
        classId,
        teacherUserId: ids.teacher,
        kind: "live",
        title: "Fluxo de caixa oficial",
        body: "Fluxo de caixa é o registro de entradas e saídas. Projete o saldo para planejar compromissos.",
        transcript: "",
        videoUrl: null,
        version: 1,
        status: "published",
        startsAt,
        endedAt: null,
        roomId: null,
        position: 0,
      },
    }),
  );
  const enrollment = enrollmentSchema.parse(
    await saveCatalogEntity(admin, {
      entity: "enrollment",
      expectedRevision: 0,
      record: {
        id: randomUUID(),
        studentUserId: userId,
        courseId,
        classId,
        planId: null,
        status: "active",
        startsAt: null,
        endsAt: null,
        revision: 1,
      },
    }),
  );
  const source = lessonTextSource(lesson.id, lesson.version, "body", lesson.body)!;
  const draft = draftFixture();
  Object.assign(draft, {
    courseId,
    classId,
    lessonIds: [lessonId],
    sources: [source],
    rules: { ...draft.rules, attempts: 1 },
  });
  draft.questions = [
    {
      ...draft.questions[0]!,
      options: ["Registro de entradas e saídas", "Outra resposta"],
      sourceIds: [source.id],
      topic: "Fluxo de caixa",
      answerKey: {
        ...draft.questions[0]!.answerKey,
        correctAnswer: "Registro de entradas e saídas",
      },
    },
  ];
  const saved = await saveAssessmentDraft(teacher, draft),
    version = await publishAssessment(teacher, {
      draftId: saved.id,
      expectedRevision: saved.revision,
      audience: { ...audienceFixture(), studentIds: [userId] },
    });
  let attempt = await startAttempt(student, version.id);
  attempt = await saveAttemptAnswers(student, {
    attemptId: attempt.id,
    expectedRevision: attempt.revision,
    edits: { [draft.questions[0]!.id]: "Registro de entradas e saídas" },
  });
  attempt = await finishAttempt(student, {
    attemptId: attempt.id,
    expectedRevision: attempt.revision,
  });
  return {
    admin,
    teacher,
    student,
    service,
    lesson,
    enrollment,
    attempt,
    version,
    async release() {
      return releaseGrade(teacher, {
        attemptId: attempt.id,
        expectedRevision: attempt.revision,
        proposalId: null,
        awardedPoints: { [draft.questions[0]!.id]: 3 },
        feedback: "PRIVATE_GRADE_FEEDBACK_SENTINEL",
      });
    },
  };
}
export async function configureSupportAi(admin: AiPolicyContext) {
  await replaceProviderSecret(admin, { provider: "openai", secret: "fixture-support-secret" });
  const current = await getAiConfig(admin),
    permissions = Object.fromEntries(
      aiToolNames.map((name) => [name, false]),
    ) as typeof current.permissions;
  for (const name of [
    "support_chat",
    "read_student_context",
    "read_progress",
    "read_grades",
    "read_plan",
    "recommend_content",
    "search_lessons",
    "search_materials",
    "create_ticket",
  ] as const)
    permissions[name] = true;
  const configured = await saveAiConfig(admin, {
    expectedVersion: current.version,
    patch: {
      enabled: false,
      generation: { provider: "openai", model: "fixture-support-generation" },
      embeddings: { provider: "openai", model: "fixture-support-embedding", dimension: 2 },
      permissions,
      limits: {
        ...current.limits,
        globalDailyRequests: 100000,
        userDailyRequests: 100000,
        requestsPerMinute: 10000,
        maxConcurrent: 10,
        maxInputTokens: 100000,
        maxOutputTokens: 3000,
        dailyBudgetMicros: null,
      },
    },
  });
  const service = await localFixtureClient(ids.admin, "service_role");
  expect(
    (
      await service.rpc("ai_record_connection", {
        p_actor: ids.admin,
        p_version: configured.version,
        p_connection: {
          status: "ok",
          configVersion: configured.version,
          testedAt: new Date().toISOString(),
          errorCode: null,
          structuredOutput: true,
          tools: true,
          embeddings: true,
          temperature: false,
        },
      })
    ).error,
  ).toBeNull();
  return saveAiConfig(admin, { expectedVersion: configured.version, patch: { enabled: true } });
}
