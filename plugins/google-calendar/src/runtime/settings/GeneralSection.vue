<script setup lang="ts">
// Registered with `ctx.addGeneralSettingsSection` in module.ts: the signed-in Google account
// with Sign out, or a Sign in button. It talks only to the plugin's account channels; the main
// module owns the session (src/session.ts).
import { ACCOUNT_CHANNELS, type GoogleAccount } from '../../account'
import { errorMessage } from '@nuxtbuilder/kit/shared'

const account = ref<GoogleAccount>()
/**
 * `busy` is a sign-out under way. A sign-in under way shows as the account's `signing-in`
 * status instead: it does not go through `run`, which would ignore a second press.
 */
const { run, busy, error } = useAsyncAction()

const invoke = async (channel: string) =>
  (await useDesktop()?.invoke(channel)) as GoogleAccount | undefined

async function request(channel: string): Promise<void> {
  try {
    const next = await invoke(channel)
    if (next) account.value = next
  } catch (cause) {
    error.value = errorMessage(cause)
    // A failed sign-in or sign-out may still have changed the session (for example, cleared).
    await load()
  }
}

async function load(): Promise<void> {
  try {
    account.value = await invoke(ACCOUNT_CHANNELS.account)
  } catch (cause) {
    error.value = errorMessage(cause)
  }
}

/** Why the last sign-in failed (also one from the tray), or why Google refuses the session. */
const accountError = computed(() =>
  account.value && 'error' in account.value ? account.value.error : undefined
)

// Pressed again while signing in, it cancels that sign-in and opens a fresh one.
const signIn = () => {
  account.value = { status: 'signing-in' }
  error.value = undefined
  return request(ACCOUNT_CHANNELS.signIn)
}
const signOut = () => run(() => request(ACCOUNT_CHANNELS.signOut))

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
        :label="account?.status === 'signing-in' ? 'Restart sign-in' : 'Sign in'"
        :disabled="account === undefined"
        @click="signIn"
      />
    </div>

    <p
      v-if="error ?? accountError"
      class="mt-2 text-sm text-error"
    >
      {{ error ?? accountError }}
    </p>
  </UCard>
</template>
