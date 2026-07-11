import type { ViewStyle } from "react-native";

export const flexRow = (isRTL: boolean): Pick<ViewStyle, "flexDirection"> => ({
  flexDirection: isRTL ? "row-reverse" : "row",
});
