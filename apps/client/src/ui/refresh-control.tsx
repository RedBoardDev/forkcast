import { useState } from "react";
import { RefreshControl } from "react-native";
import { useTokens } from "./tokens";

// Background polling must not start a native pull animation or shift the scroll position.
export function useRefreshControl(refetch: () => Promise<unknown>) {
  const [pulling, setPulling] = useState(false);
  const tokens = useTokens();
  const onRefresh = async () => {
    if (pulling) return;
    setPulling(true);
    try {
      await refetch();
    } finally {
      setPulling(false);
    }
  };
  return <RefreshControl refreshing={pulling} tintColor={tokens.oliveText} onRefresh={onRefresh} />;
}
