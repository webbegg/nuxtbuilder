<script setup lang="ts">
// Registered with `ctx.addGeneralSettingsSection` in module.ts: the signed-in Google account
// with Sign out, or a Sign in button. It talks only to the plugin's account channels; the main
// module owns the session (src/session.ts).
import { ACCOUNT_CHANNELS, type GoogleAccount } from '../../account'

const account = ref<GoogleAccount>()
const busy = ref(false)
const error = ref<string>()

const invoke = async (channel: string) =>
  (await useDesktop()?.invoke(channel)) as GoogleAccount | undefined

async function run(channel: string): Promise<void> {
  busy.value = true
  error.value = undefined
  try {
    const next = await invoke(channel)
    if (next) account.value = next
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
    // A failed sign-in or sign-out may still have changed the session (for example, cleared).
    await load()
  } finally {
    busy.value = false
  }
}

async function load(): Promise<void> {
  try {
    account.value = await invoke(ACCOUNT_CHANNELS.account)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

const signIn = () => run(ACCOUNT_CHANNELS.signIn)
const signOut = () => run(ACCOUNT_CHANNELS.signOut)

// The tray can sign in too, and Google can end the session: read it again on focus.
const reload = () => {
  if (!busy.value) void load()
}
onMounted(() => {
  void load()
  window.addEventListener('focus', reload)
})
onBeforeUnmount(() => window.removeEventListener('focus', reload))
</script>

<template>
  <UCard>
    <template #header>
      <span class="font-medium">Google account</span>
    </template>

    <div class="flex items-center justify-between gap-4">
      <p
        v-if="account?.status === 'signed-in'"
        class="text-sm"
      >
        Signed in as <span class="font-medium">{{ account.email }}</span>
      </p>
      <p
        v-else-if="account?.status === 'signing-in'"
        class="text-sm text-muted"
      >
        Finish signing in in your browser.
      </p>
      <p
        v-else-if="account?.status === 'unconfigured'"
        class="text-sm text-muted"
      >
        Google sign-in is not configured in this build.
      </p>
      <p
        v-else
        class="text-sm text-muted"
      >
        Sign in to see your calendar's meetings.
      </p>

      <UButton
        v-if="account?.status === 'signed-in'"
        label="Sign out"
        color="neutral"
        variant="outline"
        :loading="busy"
        @click="signOut"
      />
      <UButton
        v-else-if="account?.status !== 'unconfigured'"
        label="Sign in"
        :loading="busy || account?.status === 'signing-in'"
        :disabled="account === undefined"
        @click="signIn"
      />
    </div>

    <p
      v-if="error"
      class="mt-2 text-sm text-error"
    >
      {{ error }}
    </p>
  </UCard>
</template>
