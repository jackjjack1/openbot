import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useQueryScope } from "@/features/auth/context/mobile-session-context";
import { queryKeys } from "@/features/workspace/model/query-keys";

export function useThreadsLoading(serverId: string, visit: string | null): boolean {
  const queryScope = useQueryScope();
  const threads = useIsFetching({ queryKey: queryKeys.serverTasks(queryScope, serverId) });
  const requests = useIsFetching({ queryKey: queryKeys.attentionQueue(queryScope, serverId) });
  const [startedVisit, setStartedVisit] = useState<string | null>(null);
  useEffect(() => setStartedVisit(visit), [visit]);
  return startedVisit !== visit || threads > 0 || requests > 0;
}
