import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useServerInfo } from "../../lib/api/server-info";
import { useApi, useSession } from "../../lib/api/session";
import { strings } from "../../lib/strings";
import { hostOf, unpairDevice } from "../pairing/pairing";
import { confirmAction, Group, Row } from "./rows";

export function ServerGroup() {
  const router = useRouter();
  const api = useApi();
  const { state, signOut } = useSession();
  const server = useServerInfo(0);
  const copy = strings.settings;
  const unpair = useMutation({
    mutationFn: unpairDevice,
    networkMode: "always",
    retry: false,
    onError: () => void server.refetch(),
  });
  const matched = state.status === "paired" && server.data?.instanceId === state.session.instanceId;
  const unavailable = server.isError || server.isPaused;
  const status = server.isFetching
    ? copy.checking
    : unavailable
      ? copy.unreachable
      : matched
        ? copy.available
        : copy.changed;
  const ok = matched && !unavailable;
  const host = hostOf(api.baseUrl);
  return (
    <Group title={copy.server}>
      <Row
        icon={
          server.isFetching ? "clock" : unavailable ? "cloudOff" : matched ? "check" : "alertCircle"
        }
        color={server.isFetching ? "olive" : ok ? "mint" : "coral"}
        title={host}
        description={[
          server.data?.instanceName,
          status,
          ok && server.data?.capabilities && !server.data.capabilities.recipeAi ? "Sans IA" : null,
          ok && server.data?.serverVersion ? `v${server.data.serverVersion}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        onPress={() => void server.refetch()}
        disabled={server.isFetching}
        hint={copy.test}
        accessory="rotateCcw"
      />
      <Row
        icon="link"
        title={copy.change}
        disabled={unpair.isPending}
        onPress={() => router.push("/pair")}
      />
      <Row
        icon="x"
        title={unpair.isPending ? copy.unpairing : copy.unpair}
        destructive
        accessory={null}
        disabled={unpair.isPending}
        description={unpair.isError ? copy.unpairFailed : undefined}
        onPress={() =>
          confirmAction(copy.unpairTitle(host), copy.unpairBody, copy.unpairAction, () =>
            unpair.mutate({ api, signOut }),
          )
        }
      />
    </Group>
  );
}
