import AsyncStorage from "@react-native-async-storage/async-storage";
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Appearance, Platform, StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from "react-native";
import { DEFAULT_THEME_PREFERENCE, palettes, type ColorScheme, type ThemeColors, type ThemePreference } from "./palette";

/** Where the choice from Settings → Theme is kept, so it survives a restart. */
const STORAGE_KEY = "campconnect.theme";
/** Never keep the app behind the splash screen longer than this, even if storage does not answer. */
const LOAD_TIMEOUT_MS = 1500;

// Keep the splash screen up until the saved theme is known, so a dark-mode user never sees a white flash.
SplashScreen.preventAutoHideAsync().catch(() => {});

type ThemeValue = {
  /** What is on screen now. */
  scheme: ColorScheme;
  isDark: boolean;
  /** What the person chose in Settings → Theme. */
  preference: ThemePreference;
  colors: ThemeColors;
  /** Switches at once (no restart) and remembers the choice. */
  setPreference: (preference: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeValue | null>(null);

function isPreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

/**
 * Native pieces (alerts, action sheets, keyboards, pickers) follow an explicit choice as well. The web build has no
 * override (react-native-web's Appearance lacks setColorScheme), and a failure here must never block the theme itself.
 */
function applyNativeOverride(preference: ThemePreference) {
  if (Platform.OS === "web" || typeof Appearance.setColorScheme !== "function") return;
  try {
    Appearance.setColorScheme(preference === "system" ? "unspecified" : preference);
  } catch {
    // The app still switches; only native pieces keep the phone's appearance.
  }
}

/**
 * Light or dark for the whole app: the saved choice (Light, Dark, or the phone's appearance for System Default), and
 * Dark until one is made: someone who never opened Settings → Theme sees the app in Dark on iOS and Android alike.
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  // With no override in place this is the phone's own setting, and it updates the moment the phone switches.
  const phone = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference | null>(null);
  // Set once the person picks a theme in this session, so a slow storage read can never undo their choice.
  const picked = useRef(false);

  useEffect(() => {
    let active = true;
    let settled = false;
    const settle = (value: ThemePreference) => {
      if (!active || settled) return;
      settled = true;
      setPreferenceState(value);
      applyNativeOverride(value);
    };
    // Never hold the splash screen for long: start with the default (Dark) if storage is slow…
    const timer = setTimeout(() => settle(DEFAULT_THEME_PREFERENCE), LOAD_TIMEOUT_MS);
    AsyncStorage.getItem(STORAGE_KEY).then(
      (stored) => {
        const saved = isPreference(stored) ? stored : DEFAULT_THEME_PREFERENCE;
        if (!settled) return settle(saved);
        // …and still switch to the saved choice when it arrives late, unless the person has picked one meanwhile.
        if (active && !picked.current && saved !== DEFAULT_THEME_PREFERENCE) {
          setPreferenceState(saved);
          applyNativeOverride(saved);
        }
      },
      () => settle(DEFAULT_THEME_PREFERENCE),
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    picked.current = true;
    // The override goes first, so the very next render already sees the phone's real setting for System Default.
    applyNativeOverride(next);
    setPreferenceState(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }, []);

  const scheme: ColorScheme = preference === "light" || preference === "dark" ? preference : phone === "dark" ? "dark" : "light";

  // The root view behind every screen (seen during transitions and behind the keyboard) matches too.
  useEffect(() => {
    if (preference) SystemUI.setBackgroundColorAsync(palettes[scheme].bg).catch(() => {});
  }, [scheme, preference]);
  // The splash screen comes down in the root layout (app/_layout.tsx), once the stored session has been read too.

  const value = useMemo<ThemeValue>(
    () => ({ scheme, isDark: scheme === "dark", preference: preference ?? DEFAULT_THEME_PREFERENCE, colors: palettes[scheme], setPreference }),
    [scheme, preference, setPreference],
  );
  // Headers, tab bars and screen backgrounds drawn by the navigator. Its `card` paints the headers and the tab bar, so it takes `bar`.
  const navigationTheme = useMemo(() => {
    const base = scheme === "dark" ? DarkTheme : DefaultTheme;
    const c = palettes[scheme];
    return { ...base, dark: scheme === "dark", colors: { ...base.colors, primary: c.brand, background: c.bg, card: c.bar, text: c.text, border: c.border, notification: c.dangerFill } };
  }, [scheme]);

  // The splash screen is still showing while the saved choice loads.
  if (!preference) return null;
  return (
    <ThemeContext.Provider value={value}>
      <NavigationThemeProvider value={navigationTheme}>{children}</NavigationThemeProvider>
    </ThemeContext.Provider>
  );
}

export function useAppTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useAppTheme must be used inside AppThemeProvider");
  return value;
}

/** The palette for the current theme. */
export function useColors(): ThemeColors {
  return useAppTheme().colors;
}

/**
 * Styles that follow the theme. Declare once per file, next to where StyleSheet.create used to be:
 *   const useStyles = makeStyles((colors) => ({ row: { backgroundColor: colors.card } }));
 * and call `const styles = useStyles();` in each component. Each theme's sheet is built once and reused.
 */
/** A sheet's styles by name, as StyleSheet.create takes them (React Native no longer exports its own NamedStyles). */
type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

export function makeStyles<T extends NamedStyles<T> | NamedStyles<any>>(
  factory: (colors: ThemeColors, scheme: ColorScheme) => T & NamedStyles<any>,
): () => T {
  const sheets: Partial<Record<ColorScheme, T>> = {};
  return function useStyles(): T {
    const { scheme } = useAppTheme();
    const existing = sheets[scheme];
    if (existing) return existing;
    const created = StyleSheet.create(factory(palettes[scheme], scheme)) as T;
    sheets[scheme] = created;
    return created;
  };
}
