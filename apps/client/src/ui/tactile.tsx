import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { feedback } from "./feedback";

const Touch = Animated.createAnimatedComponent(Pressable);
interface Props extends Omit<PressableProps, "style" | "children"> {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  pulse?: "selection" | "light" | "medium" | false;
}

export const Tactile = ({ style, pulse = "selection", onPress, children, ...rest }: Props) => {
  const scale = useSharedValue(1);

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: 1 - (1 - scale.value) * 3,
  }));
  return (
    <Touch
      accessibilityRole="button"
      {...rest}
      onPressIn={() => {
        scale.value = withTiming(0.966, { duration: 80 });
      }}
      onPressOut={() => {
        scale.value = withSpring(1, { stiffness: 360, damping: 21, mass: 0.6 });
      }}
      onPress={
        onPress
          ? (e) => {
              if (pulse) feedback(pulse);
              onPress(e);
            }
          : undefined
      }
      style={[style, !rest.disabled && animated]}
    >
      {children}
    </Touch>
  );
};
