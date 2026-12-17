import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  ACADEMIC_ROLE_OPTIONS,
  academicRoleOf,
  finishOnboarding,
  FLOW_STEP_COUNT,
  flowStepNumber,
  isOrganizationRole,
  isWelcomeStep,
  nextWelcomeStep,
  previousWelcomeStep,
  setAcademicRole,
  welcomeStepCopy,
  type AcademicRole,
  type WelcomeStep,
} from "@apartment-book/shared";
import { Segmented } from "@/components/form";
import { Button, Loading, Screen } from "@/components/ui";
import { OrganizationsStep, PeopleStep } from "@/components/welcome/follow-steps";
import { AcademicStep, BackgroundStep, CoursesStep, ProfilePhotoStep } from "@/components/welcome/profile-steps";
import { alertWithHaptic } from "@/lib/haptics";
import { errorText } from "@/lib/hooks";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { space, textStyle } from "@/lib/theme";
import { makeStyles, useColors } from "@/lib/theme-provider";

/**
 * The sign-up flow after the account exists (migration 84; packages/shared/src/onboarding.ts has the steps, their
 * order and their words): studies, courses, background, profile, then people and organizations to follow. A new
 * student or professor is sent here by the tabs' layout while their flow is open; "Finish later" on any step, or the
 * last step's button, closes it (finish_onboarding()) and opens the app. Afterwards the same screen is how a step is
 * finished or changed: Home's "finish your profile" prompt and Settings open it at a step (`?step=`), where it has a
 * Close instead. Every step is optional: Skip moves on without saving.
 */
export default function WelcomeScreen() {
  const colors = useColors();
  const styles = useStyles();
  const router = useRouter();
  const { profile, refreshProfile } = useSession();
  const params = useLocalSearchParams<{ step?: string }>();
  const [step, setStep] = useState<WelcomeStep>(isWelcomeStep(params.step) ? params.step : "academic");
  const [finishing, setFinishing] = useState(false);
  const [changingRole, setChangingRole] = useState(false);

  if (!profile) return <Loading />;
  const role = academicRoleOf(profile);
  // Only an account whose flow is open has no time yet; a database from before migration 84 has no such column.
  const open = profile.onboarded_at === null && !isOrganizationRole(profile.role);
  const copy = welcomeStepCopy(step, role);
  const number = flowStepNumber(step);
  const previous = previousWelcomeStep(step);
  const next = nextWelcomeStep(step);

  /** Leaves the flow: closes it if it is open, then Home (or back to where a finished account came from). */
  async function leave() {
    if (!open) {
      if (router.canGoBack()) router.back();
      else router.replace("/");
      return;
    }
    setFinishing(true);
    try {
      await finishOnboarding(supabase);
      await refreshProfile();
      router.replace("/");
    } catch (e) {
      alertWithHaptic("error", "Couldn't finish", errorText(e, "Check your connection and try again."));
    } finally {
      setFinishing(false);
    }
  }

  function forward() {
    if (next) setStep(next);
    else void leave();
  }

  /** Student or professor is the person's to say while the flow is open (an account made with Google carries no form). */
  async function changeRole(to: AcademicRole) {
    if (to === role || changingRole) return;
    setChangingRole(true);
    try {
      await setAcademicRole(supabase, to);
      await refreshProfile();
    } catch (e) {
      alertWithHaptic("error", "Couldn't change", errorText(e));
    } finally {
      setChangingRole(false);
    }
  }

  const props = { profile, role, onDone: forward };
  return (
    <Screen scroll>
      <Stack.Screen
        options={{
          title: number ? `Step ${number} of ${FLOW_STEP_COUNT}` : open ? "You're in" : "Suggestions",
          // While the flow is open there is nothing behind this screen to go back to.
          headerBackVisible: !open,
          gestureEnabled: !open,
          headerRight: () => (
            <Pressable onPress={() => void leave()} disabled={finishing} hitSlop={8} accessibilityRole="button" accessibilityLabel={open ? "Finish later" : "Close"} testID="welcome-leave">
              <Text style={{ color: colors.brand, fontSize: 16, fontWeight: "600", opacity: finishing ? 0.5 : 1 }}>{open ? "Finish later" : "Close"}</Text>
            </Pressable>
          ),
        }}
      />
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ gap: space.lg }}>
        {number ? (
          <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: FLOW_STEP_COUNT, now: number }}>
            <View style={[styles.fill, { width: `${(number / FLOW_STEP_COUNT) * 100}%` }]} />
          </View>
        ) : null}
        <View style={{ gap: 6 }}>
          <Text style={{ ...textStyle.title1, color: colors.text }} accessibilityRole="header">
            {copy.title}
          </Text>
          <Text style={{ color: colors.muted, fontSize: 16 }}>{copy.body}</Text>
        </View>

        {step === "academic" && open ? <Segmented options={ACADEMIC_ROLE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))} value={role} onChange={(to) => void changeRole(to)} /> : null}
        {/* Keyed by step and role, so each step starts from what is saved and a change of role redraws its fields. */}
        {step === "academic" ? <AcademicStep key={`academic-${role}`} {...props} /> : null}
        {step === "courses" ? <CoursesStep key="courses" {...props} /> : null}
        {step === "background" ? <BackgroundStep key="background" {...props} /> : null}
        {step === "profile" ? <ProfilePhotoStep key="profile" {...props} /> : null}
        {step === "people" ? <PeopleStep profile={profile} /> : null}
        {step === "organizations" ? <OrganizationsStep profile={profile} role={role} /> : null}

        {step === "people" ? <Button title="Continue" size="large" onPress={forward} /> : null}
        {step === "organizations" ? <Button title={open ? "Go to UniBuzz" : "Done"} size="large" loading={finishing} onPress={() => void leave()} testID="welcome-finish" /> : null}
        <View style={styles.footer}>
          {previous ? <Button title="Back" variant="ghost" onPress={() => setStep(previous)} /> : <View />}
          {number && next ? <Button title="Skip" variant="ghost" onPress={() => setStep(next)} accessibilityHint="You can add this later" testID="welcome-skip" /> : null}
        </View>
        <View style={{ height: 24 }} />
      </KeyboardAvoidingView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  track: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: "hidden" },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.brand },
  footer: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm },
}));
