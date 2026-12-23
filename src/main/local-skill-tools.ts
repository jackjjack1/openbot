import { join, posix } from "node:path";
import { MANAGED_SKILL_FOLDERS } from "@openbot/contracts/agent-providers";
import type { InstalledSkill } from "@openbot/contracts/ipc";
import { registerPublicValues } from "@openbot/logging";
import { Effect } from "effect";
import type { LocalSkillTools } from "../backend/agent/skill-tools";
import { ToolOperationFailed, toToolOperationFailed } from "../backend/agent/tool-operation";
import type { LostLocalSkill, SkillMarketplaceService } from "./skill-marketplace-service";

export const keepSkillIdsReadable = (installed: readonly InstalledSkill[]) =>
  Effect.sync(() =>
    registerPublicValues(
      installed
        .filter((skill) => skill.origin !== "workspace")
        .flatMap((skill) => [skill.skillId, ...skill.skillId.split(":")]),
    ),
  );

const lostSkillFailure = (lost: LostLocalSkill, lastStep: string) =>
  new ToolOperationFailed({
    cause: new Error(
      `Skill ${lost.skillId} is installed, but the skill library no longer has it. Copy ${lost.folder} to another folder in the workspace, remove ${lost.skillId} with uninstall_skill, then ${lastStep}`,
    ),
  });

const CREATE_FROM_COPY = "use create_skill with the copy.";
const CREATE_WITH_NEW_NAME =
  "change the name in the SKILL.md of the copy and use create_skill with it. The library has a different skill with the old name.";
const installSaved = (saved: { id: string; version: number }) =>
  `install skill ${saved.id} revision ${saved.version} with install_local_skill. Do not create it again.`;

export function localSkillTools(skills: SkillMarketplaceService): LocalSkillTools {
  const library = skills.requireLocalLibrary();
  const savedSkill = (matches: (skill: { id: string; slug: string }) => boolean) =>
    library.list().pipe(
      Effect.map((saved) => saved.find(matches)),
      Effect.orElseSucceed(() => undefined),
    );
  const explainLostSkill =
    (callerId: string | undefined, targetId: string | undefined, skillId: string) =>
    <A>(operation: Effect.Effect<A, ToolOperationFailed>): Effect.Effect<A, ToolOperationFailed> =>
      operation.pipe(
        Effect.catch((failure) =>
          Effect.gen(function* () {
            const ownSkill = callerId !== undefined && callerId === targetId;
            const lostSkills = ownSkill ? yield* skills.lostLocalSkills(callerId) : [];
            if (!lostSkills.length) return yield* failure;
            const requested = lostSkills.find((lost) => lost.skillId === skillId);
            const saved = yield* savedSkill(
              requested ? ({ slug }) => slug === requested.slug : ({ id }) => id === skillId,
            );
            if (requested && !saved) return yield* lostSkillFailure(requested, CREATE_FROM_COPY);
            const lost = requested ?? lostSkills.find(({ slug }) => slug === saved?.slug);
            if (!lost || !saved) return yield* failure;
            const sameSkill = !requested || (yield* skills.libraryHoldsFiles(saved.id, lost.files));
            return yield* lostSkillFailure(lost, sameSkill ? installSaved(saved) : CREATE_WITH_NEW_NAME);
          }),
        ),
      );
  return {
    list: () => library.listWithUnreadable().pipe(toToolOperationFailed),
    get: (input) =>
      Effect.gen(function* () {
        const detail = yield* library
          .get(input.skillId, input.revision)
          .pipe(toToolOperationFailed, explainLostSkill(input.callerId, input.callerId, input.skillId));
        return { ...detail, archivePath: join(library.root, detail.id, String(detail.version), "bundle.zip") };
      }),
    revise: (input) =>
      Effect.gen(function* () {
        const installed = yield* skills.installedRevision(input.agentId, input.skillId).pipe(toToolOperationFailed);
        const skill = yield* library
          .revise(input.agentId, input.skillId, input.expectedRevision, input.sourcePath)
          .pipe(toToolOperationFailed, explainLostSkill(input.callerId, input.agentId, input.skillId));
        if (installed === null) return skill;
        yield* skills.installLocal({ agentId: input.agentId, skillId: skill.id, revision: skill.version }).pipe(
          Effect.mapError(
            (failure) =>
              new ToolOperationFailed({
                cause: new Error(
                  `Skill ${skill.id} was saved as revision ${skill.version}, but your installed copy was not replaced${failure.cause instanceof Error ? `: ${failure.cause.message}` : "."} Install revision ${skill.version} with install_local_skill. Do not revise it again.`,
                ),
              }),
          ),
        );
        return skill;
      }),
    install: (input) =>
      skills.installLocal(input).pipe(
        Effect.tap((skill) => keepSkillIdsReadable([skill])),
        toToolOperationFailed,
        explainLostSkill(input.callerId, input.agentId, input.skillId),
      ),
    listInstalled: (agentId) =>
      skills.listInstalled(agentId).pipe(Effect.tap(keepSkillIdsReadable), toToolOperationFailed),
    setEnabled: (input) =>
      skills.setEnabled(input).pipe(
        Effect.tap((skill) => keepSkillIdsReadable([skill])),
        toToolOperationFailed,
      ),
    uninstall: (input) => skills.uninstall(input).pipe(toToolOperationFailed),
    create: (input) =>
      Effect.gen(function* () {
        const skill = yield* library.create(input.agentId, input.sourcePath).pipe(toToolOperationFailed);
        const source = posix.normalize(input.sourcePath);
        if (MANAGED_SKILL_FOLDERS.some((folder) => source === `${folder}/${skill.slug}`)) return skill;
        yield* skills.installLocal({ agentId: input.agentId, skillId: skill.id, revision: skill.version }).pipe(
          Effect.mapError(
            (failure) =>
              new ToolOperationFailed({
                cause: new Error(
                  `Skill ${skill.id} was saved as revision ${skill.version}, but installation failed${failure.cause instanceof Error ? `: ${failure.cause.message}` : "."} Read it and retry install_local_skill; do not create it again.`,
                ),
              }),
          ),
          explainLostSkill(input.callerId, input.agentId, skill.id),
        );
        return skill;
      }),
  };
}
