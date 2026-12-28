import { Stack } from "expo-router";
import { strings } from "../../../lib/strings";
import { largeTitleOptions } from "../../../ui/navigation";

export default function LibraryLayout() {
  return (
    <Stack screenOptions={largeTitleOptions()}>
      <Stack.Screen name="index" options={{ headerShown: false, title: strings.library.title }} />
    </Stack>
  );
}
