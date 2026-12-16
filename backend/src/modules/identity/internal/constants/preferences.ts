/**
 * Starting accessibility preferences per learning need: same as HunarHubApp
 * `shared/schemas/preferences.ts` (`defaultPreferencesFor`), so accounts made here behave the same in both apps.
 */
export const BASE_PREFERENCES = Object.freeze({
  fontScale: 1,
  highContrast: false,
  theme: "system",
  captionsDefault: true,
  signWindowDefault: true,
  speechRate: 1,
  reducedMotion: false,
  voiceAssistant: false,
  assistantInput: "voice",
  shortcuts: {},
});

export const defaultPreferencesFor = (disabilities: readonly string[]): Record<string, unknown> => {
  const prefs: Record<string, unknown> = { ...BASE_PREFERENCES, shortcuts: {} };
  if (disabilities.includes("deaf") || disabilities.includes("hard_of_hearing")) {
    prefs.captionsDefault = true;
    prefs.signWindowDefault = disabilities.includes("deaf");
  }
  if (disabilities.includes("blind")) {
    prefs.fontScale = 1.5;
    prefs.highContrast = true;
    prefs.voiceAssistant = true;
  }
  if (disabilities.includes("speech_impaired")) prefs.assistantInput = "chat";
  return prefs;
};
