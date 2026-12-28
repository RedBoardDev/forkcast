import { Stack } from "expo-router";
import { strings } from "../../../lib/strings";
import { largeTitleOptions } from "../../../ui/navigation";

export default function SearchStack() {
  return (
    <Stack screenOptions={largeTitleOptions()}>
      <Stack.Screen name="index" options={{ headerShown: false, title: strings.search.title }} />
    </Stack>
  );
}
