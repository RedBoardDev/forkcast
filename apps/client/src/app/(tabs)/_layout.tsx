import { NativeTabs } from "expo-router/native-tabs";
import { useDraftCount } from "../../features/capture/use-draft-count";
import { strings } from "../../lib/strings";
import { useTokens } from "../../ui";

export default function TabsLayout() {
  const tokens = useTokens();
  const drafts = useDraftCount();
  return (
    <NativeTabs
      tintColor={tokens.oliveText}
      indicatorColor={tokens.oliveTint}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="(library)">
        <NativeTabs.Trigger.Icon sf={{ default: "book", selected: "book.fill" }} md="menu_book" />
        <NativeTabs.Trigger.Label>{strings.tabs.library}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="add">
        <NativeTabs.Trigger.Icon
          sf={{ default: "plus.circle", selected: "plus.circle.fill" }}
          md="add_circle"
        />
        <NativeTabs.Trigger.Label>{strings.tabs.add}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="captures">
        <NativeTabs.Trigger.Icon sf={{ default: "tray", selected: "tray.fill" }} md="inbox" />
        <NativeTabs.Trigger.Label>{strings.capture.hubTitle}</NativeTabs.Trigger.Label>
        {drafts > 0 ? <NativeTabs.Trigger.Badge>{String(drafts)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="search" role="search">
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
        <NativeTabs.Trigger.Label>{strings.tabs.search}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
