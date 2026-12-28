import { type ComponentRef, useCallback, useEffect, useRef } from "react";
import { Keyboard, Platform, type ScrollView, TextInput } from "react-native";

type Bounds = Pick<DOMRect, "top" | "bottom">;

export const revealOffset = (frame: Bounds, field: Bounds) => {
  const start = field.top - frame.top - 10;
  const end = field.bottom - frame.bottom + 10;
  if (start < 0 && end > 0) return 0;
  if (start < 0) return start;
  return Math.max(0, end);
};

export function useFieldVisibility() {
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const reveal = useCallback(() => {
    if (Platform.OS === "web") return;
    requestAnimationFrame(() => {
      const viewport = ref.current;
      const field = TextInput.State.currentlyFocusedInput();
      if (!viewport || !field || !viewport.contains(field)) return;
      const delta = revealOffset(viewport.getBoundingClientRect(), field.getBoundingClientRect());
      if (Math.abs(delta) > 1)
        viewport.scrollTo({ y: Math.max(0, viewport.scrollTop + delta), animated: true });
    });
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") return;
    // The first layout event can precede the end of the keyboard animation.
    const subscription = Keyboard.addListener("keyboardDidShow", reveal);
    return () => subscription.remove();
  }, [reveal]);
  return { ref, onFocus: reveal, onLayout: reveal, onContentSizeChange: reveal };
}
