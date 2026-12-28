import { Tabs } from "expo-router";
import { useDraftCount } from "../../features/capture/use-draft-count";
import { strings } from "../../lib/strings";
import { Icon, useTokens } from "../../ui";

const destinations = [
  ["(library)", strings.tabs.library, "book"],
  ["add", strings.tabs.add, "plus"],
  ["captures", strings.capture.hubTitle, "inbox"],
  ["search", strings.tabs.search, "search"],
] as const;

export default function TabsLayout() {
  const t = useTokens();
  const drafts = useDraftCount();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.oliveText,
        tabBarInactiveTintColor: t.textSecondary,
      }}
    >
      {destinations.map(([name, title, icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ focused, size }) => (
              <Icon name={icon} color={focused ? t.oliveText : t.textSecondary} size={size} />
            ),
            ...(name === "captures" && drafts > 0 ? { tabBarBadge: drafts } : {}),
          }}
        />
      ))}
    </Tabs>
  );
}
