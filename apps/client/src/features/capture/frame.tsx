import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { TaskScreen } from "../../ui/task-screen";

interface Props {
  title: string;
  subtitle: string;
  progress: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export const CaptureFrame = ({ title, subtitle, progress, footer, children }: Props) => {
  const router = useRouter();
  return (
    <TaskScreen
      title={title}
      subtitle={progress ? undefined : subtitle}
      onClose={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      footer={progress ? null : footer}
    >
      {progress ?? children}
    </TaskScreen>
  );
};
