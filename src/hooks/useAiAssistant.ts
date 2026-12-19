// AI connection (Settings key or the desktop bridge), the assistant drawer and the settings dialog.
import { useEffect, useState } from "react";
import { loadSettings } from "../components/SettingsDialog";
import { DESKTOP_KEY, desktopAI, setActiveModel, type AiStatus } from "../ai/bridge";

export function useAiAssistant() {
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiTab, setAiTab] = useState<"plan" | "chat">("plan");
  // Desktop: the main process holds the Groq API key; test it once at start.
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  useEffect(() => { desktopAI()?.test().then(setAiStatus); }, []);
  useEffect(() => setActiveModel(aiStatus?.model), [aiStatus]);
  const aiKey = aiStatus?.connected ? DESKTOP_KEY : settings.apiKey;
  const aiSettings = { ...settings, apiKey: aiKey };
  return { settings, setSettings, settingsOpen, setSettingsOpen, aiOpen, setAiOpen, aiTab, setAiTab, aiStatus, setAiStatus, aiKey, aiSettings };
}
