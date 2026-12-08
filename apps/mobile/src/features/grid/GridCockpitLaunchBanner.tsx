import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";

export function GridCockpitLaunchBanner(props: { readonly threadCount: number }) {
  const gt = useGT();
  const navigation = useNavigation();

  return (
    <View className="px-3 pt-1.5 pb-1">
      <Pressable
        onPress={() => navigation.navigate("GridCockpit")}
        className="flex-row items-center justify-between rounded-xl border border-border/80 bg-card/85 px-3 py-2 active:opacity-80"
      >
        <View className="flex-row items-center gap-2">
          <View className="size-2 rounded-full bg-emerald-500" />
          <Text className="font-mono text-xs font-bold text-foreground">{gt`Grid Cockpit`}</Text>
          <Text className="font-mono text-[11px] text-muted-foreground">
            {props.threadCount} {props.threadCount === 1 ? gt`agent` : gt`agents`} · {gt`Voice`}
          </Text>
        </View>
        <Text className="font-mono text-xs font-semibold text-primary">{gt`Open →`}</Text>
      </Pressable>
    </View>
  );
}
