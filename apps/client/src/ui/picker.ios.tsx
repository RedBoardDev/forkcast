import { Host, Picker, Text } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { useWindowDimensions } from "react-native";
import { type SegmentProps, Segments as WrappingSegments } from "./segments";

export function Segments<T extends string>(props: SegmentProps<T>) {
  const { width, fontScale } = useWindowDimensions();
  const { options, selected, onSelect } = props;
  if (width / fontScale < 365 || options.some(({ invalid }) => invalid)) {
    return <WrappingSegments {...props} />;
  }

  return (
    <Host style={{ width: "100%", height: 44 }} ignoreSafeArea="keyboard">
      <Picker<T>
        selection={selected}
        onSelectionChange={onSelect}
        modifiers={[pickerStyle("segmented")]}
      >
        {options.map(({ value, label }) => (
          <Text key={value} modifiers={[tag(value)]}>
            {label}
          </Text>
        ))}
      </Picker>
    </Host>
  );
}
