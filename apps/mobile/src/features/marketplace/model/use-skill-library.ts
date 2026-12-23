import type { LibrarySkill } from "@openbot/contracts/ipc";
import { useQuery } from "@tanstack/react-query";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

const NO_SKILLS: LibrarySkill[] = [];

export function useSkillLibrary(serverId: string) {
  const available = useMobileWorkspaceSelector((workspace) => workspace.canInstallLibrarySkills(serverId));
  const { loadSkillLibrary } = useMobileWorkspaceActions();
  const query = useQuery({
    queryKey: queryKeys.skillLibrary(useQueryScope(), serverId),
    enabled: available,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => (await loadSkillLibrary(serverId)).sort((left, right) => left.name.localeCompare(right.name)),
  });
  return {
    skills: query.data ?? NO_SKILLS,
    loaded: query.isSuccess,
    loading: query.isLoading,
    failed: available && query.isError && !query.data,
    retrying: query.isFetching,
    refetch: query.refetch,
  };
}
